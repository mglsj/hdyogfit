import { and, asc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
	attendance,
	batch,
	bill,
	classSession,
	expense,
	journal,
	journalLine,
	ledgerAccount,
	member,
	membership,
	membershipMember,
	membershipPeriod,
	moneyMovement,
	payment,
	paymentLeg,
	pkg,
	userProfile
} from '../db/schema';
import { coverageOn } from '#lib/domain/billing.ts';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import { monthOf } from '#lib/domain/ledger.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { fyBounds, fyMonths, matrixCell, type CellState } from '#lib/domain/reports.ts';
import { addDays } from '#lib/format.ts';
import { billState, billTotals } from './bills';
import { everRan } from './memberships';
import { authorize } from './errors';
import { partyLabels } from './parties';
import { payersWithDues } from './payments';

export type Category = 'junior' | 'senior';

/** The filters every register understands; each uses the ones that make sense for it. */
export type ReportFilters = {
	/** Inclusive dates. */
	from?: StudioDate;
	to?: StudioDate;
	batchId?: string;
	category?: Category;
	packageId?: string;
	method?: 'cash' | 'upi' | 'bank';
};

const memberFilters = (f: ReportFilters) => [
	...(f.category ? [eq(member.category, f.category)] : []),
	...(f.batchId ? [eq(member.defaultBatchId, f.batchId)] : [])
];

// ─── Annual fee matrix ───────────────────────────────────────────────────────

type BillSnapshot = { members: { id: string }[]; package?: { id: string } };

export type MatrixCell = {
	month: string;
	state: CellState | null;
	billed: number;
	paid: number;
	/** The earliest renewal (or class) date among the month's bills, as Excel showed it. */
	date: StudioDate | null;
	bills: { id: string; number: string; total: number; shared: boolean }[];
};

/**
 * The April–March fee sheet: a row per member and a cell per month, with paid, part
 * paid, due, upcoming or break. A bill shared by two people shows on both rows but is
 * counted once in the month totals.
 */
export async function annualMatrix(
	db: Db,
	actor: Actor,
	input: { fy: string } & Pick<ReportFilters, 'category' | 'batchId' | 'packageId'>,
	today: StudioDate = studioToday()
) {
	authorize(actor, 'billing.manage');
	const months = fyMonths(input.fy);
	const { from, to } = fyBounds(input.fy);
	const currentMonth = monthOf(today);

	const people = await db
		.select({
			id: member.id,
			fullName: member.fullName,
			category: member.category,
			status: member.status,
			joiningDate: member.joiningDate,
			batchName: batch.name
		})
		.from(member)
		.leftJoin(batch, eq(batch.id, member.defaultBatchId))
		.where(and(...memberFilters(input)))
		.orderBy(asc(member.fullName));

	const bills = (
		await db
			.select()
			.from(bill)
			.where(and(gte(bill.serviceFrom, from), lt(bill.serviceFrom, to)))
			.orderBy(asc(bill.serviceFrom), asc(bill.number))
	).filter((b) => !input.packageId || (b.snapshot as BillSnapshot).package?.id === input.packageId);
	const totals = await billTotals(
		db,
		bills.map((b) => b.id)
	);

	// Monthly plans with their dates: a month still to come is "upcoming" only while the
	// plan runs into it (a plan can be set to end later).
	const ids = people.map((p) => p.id);
	const monthly = ids.length
		? await db
				.select({
					memberId: membershipMember.memberId,
					packageId: membership.packageId,
					startDate: membership.startDate,
					endedOn: membership.endedOn
				})
				.from(membershipMember)
				.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
				.where(
					and(
						inArray(membershipMember.memberId, ids),
						eq(membership.kind, 'monthly'),
						sql`(${membership.endedOn} is null or ${membership.endedOn} > ${today})`,
						everRan()
					)
				)
		: [];
	const plansOf = new Map<string, typeof monthly>();
	for (const p of monthly) {
		if (input.packageId && p.packageId !== input.packageId) continue;
		plansOf.set(p.memberId, [...(plansOf.get(p.memberId) ?? []), p]);
	}
	const runsInto = (memberId: string, month: string) => {
		const first = `${month}-01`;
		const next = addDays(`${month}-28`, 4).slice(0, 7) + '-01';
		return (plansOf.get(memberId) ?? []).some(
			(p) => p.startDate < next && (p.endedOn === null || p.endedOn > first)
		);
	};

	const billsOf = new Map<string, typeof bills>();
	for (const b of bills) {
		for (const m of (b.snapshot as BillSnapshot).members) {
			const list = billsOf.get(m.id) ?? [];
			list.push(b);
			billsOf.set(m.id, list);
		}
	}

	// With a package filter, only people who had that package this year are listed.
	const listed = input.packageId
		? people.filter((p) => billsOf.has(p.id) || plansOf.has(p.id))
		: people;
	const shownBills = new Set<string>();
	const rows = listed.map((p) => {
		const own = billsOf.get(p.id) ?? [];
		const cells: MatrixCell[] = months.map((month) => {
			// A bill whose fee was taken off is cancelled: it says nothing about the month.
			const inMonth = own.filter(
				(b) => monthOf(b.serviceFrom) === month && billState(totals.get(b.id)!) !== 'cancelled'
			);
			let billed = 0;
			let paid = 0;
			for (const b of inMonth) {
				const t = totals.get(b.id)!;
				billed += t.total;
				paid += Math.min(t.paid, t.total);
				shownBills.add(b.id);
			}
			return {
				month,
				state: matrixCell({
					month,
					currentMonth,
					joinedMonth: monthOf(p.joiningDate),
					billed,
					paid,
					onMonthlyPlan: runsInto(p.id, month),
					active: p.status === 'active'
				}),
				billed,
				paid,
				date: inMonth[0]?.serviceFrom ?? null,
				bills: inMonth.map((b) => ({
					id: b.id,
					number: b.number,
					total: totals.get(b.id)!.total,
					shared: (b.snapshot as BillSnapshot).members.length > 1
				}))
			};
		});
		return {
			memberId: p.id,
			fullName: p.fullName,
			category: p.category,
			batchName: p.batchName,
			joiningDate: p.joiningDate,
			active: p.status === 'active',
			cells,
			billed: cells.reduce((s, c) => s + c.billed, 0),
			paid: cells.reduce((s, c) => s + c.paid, 0)
		};
	});

	// Month totals: each bill once, however many listed people it covers.
	const monthTotals = months.map((month) => {
		let billed = 0;
		let paid = 0;
		for (const b of bills) {
			if (!shownBills.has(b.id) || monthOf(b.serviceFrom) !== month) continue;
			const t = totals.get(b.id)!;
			billed += t.total;
			paid += Math.min(t.paid, t.total);
		}
		return { month, billed, paid, due: billed - paid };
	});
	const sum = (k: 'billed' | 'paid' | 'due') => monthTotals.reduce((s, t) => s + t[k], 0);
	return {
		fy: input.fy,
		months,
		rows,
		totals: monthTotals,
		grand: { billed: sum('billed'), paid: sum('paid'), due: sum('due') }
	};
}

// ─── Money registers ─────────────────────────────────────────────────────────

const range = (f: ReportFilters) => ({
	from: f.from ?? '1900-01-01',
	/** Exclusive end. */
	to: f.to ? addDays(f.to, 1) : '9999-12-31'
});

/** Every receipt in a period, with its cash and UPI parts; cancelled ones are marked. */
export async function paymentsRegister(db: Db, actor: Actor, f: ReportFilters) {
	authorize(actor, 'billing.manage');
	const { from, to } = range(f);
	const payments = await db
		.select()
		.from(payment)
		.where(and(gte(payment.receivedOn, from), lt(payment.receivedOn, to)))
		.orderBy(asc(payment.receivedOn), asc(payment.receiptNumber));
	const legs = payments.length
		? await db
				.select()
				.from(paymentLeg)
				.where(
					inArray(
						paymentLeg.paymentId,
						payments.map((p) => p.id)
					)
				)
		: [];
	const labels = await partyLabels(db, [...new Set(payments.map((p) => p.party))]);
	return payments
		.map((p) => {
			const own = legs.filter((l) => l.paymentId === p.id);
			const part = (method: 'cash' | 'upi') =>
				own.filter((l) => l.method === method).reduce((s, l) => s + l.amountPaise, 0);
			return {
				id: p.id,
				receivedOn: p.receivedOn,
				receiptNumber: p.receiptNumber,
				party: p.party,
				// The name printed on the receipt, so renaming a family later changes nothing here.
				payer:
					(p.snapshot as { payer?: string } | null)?.payer ?? labels.get(p.party)?.name ?? p.party,
				cash: part('cash'),
				upi: part('upi'),
				total: p.totalPaise,
				voided: p.voidedAt !== null,
				note: p.note
			};
		})
		.filter((p) => !f.method || (f.method === 'cash' ? p.cash > 0 : p.upi > 0));
}

export async function expenseRegister(
	db: Db,
	actor: Actor,
	f: ReportFilters & { expenseKind?: string }
) {
	authorize(actor, 'billing.manage');
	const { from, to } = range(f);
	return db
		.select({
			id: expense.id,
			spentOn: expense.spentOn,
			code: ledgerAccount.code,
			nameEn: ledgerAccount.nameEn,
			nameHi: ledgerAccount.nameHi,
			method: expense.method,
			payee: expense.payee,
			note: expense.note,
			amount: expense.amountPaise,
			reversed: sql<boolean>`${expense.reversedAt} is not null`
		})
		.from(expense)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, expense.accountId))
		.where(
			and(
				gte(expense.spentOn, from),
				lt(expense.spentOn, to),
				f.method === 'cash' || f.method === 'bank' ? eq(expense.method, f.method) : undefined,
				f.expenseKind ? eq(ledgerAccount.code, f.expenseKind) : undefined
			)
		)
		.orderBy(asc(expense.spentOn), asc(expense.createdAt));
}

/** Money in and out of cash and bank per posting date, by journal kind. */
async function cashFlows(db: Db, from: StudioDate, to: StudioDate) {
	return db
		.select({
			date: journal.postingDate,
			kind: journal.kind,
			sourceType: journal.sourceType,
			code: ledgerAccount.code,
			debit: sql<number>`sum(${journalLine.debitPaise})::int`,
			credit: sql<number>`sum(${journalLine.creditPaise})::int`
		})
		.from(journalLine)
		.innerJoin(journal, eq(journal.id, journalLine.journalId))
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
		.where(
			and(
				gte(journal.postingDate, from),
				lt(journal.postingDate, to),
				inArray(ledgerAccount.code, ['cash', 'bank'])
			)
		)
		.groupBy(journal.postingDate, journal.kind, journal.sourceType, ledgerAccount.code)
		.orderBy(asc(journal.postingDate));
}

async function cashAndBankBefore(db: Db, date: StudioDate) {
	const [row] = await db
		.select({
			total: sql<number>`coalesce(sum(${journalLine.debitPaise} - ${journalLine.creditPaise}), 0)::int`
		})
		.from(journalLine)
		.innerJoin(journal, eq(journal.id, journalLine.journalId))
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
		.where(and(lt(journal.postingDate, date), inArray(ledgerAccount.code, ['cash', 'bank'])));
	return row.total;
}

// Moving cash into the bank (or back) is neither money in nor money out.
const TRANSFERS = new Set(['deposit', 'cash_withdrawal']);

/**
 * The day book, like the Excel sheet: money received and paid out each day, the day's
 * balance and the running balance of cash and bank together.
 */
export async function dayBook(db: Db, actor: Actor, f: ReportFilters) {
	authorize(actor, 'billing.manage');
	const { from, to } = range(f);
	const flows = (await cashFlows(db, from, to)).filter((r) => !TRANSFERS.has(r.kind));
	let balance = await cashAndBankBefore(db, from);
	const days = [...new Set(flows.map((r) => r.date))];
	const opening = balance;
	const rows = days.map((date) => {
		const today = flows.filter((r) => r.date === date);
		const received = today.reduce((s, r) => s + r.debit, 0);
		const paidOut = today.reduce((s, r) => s + r.credit, 0);
		balance += received - paidOut;
		return { date, received, paidOut, net: received - paidOut, balance };
	});
	return { opening, rows, closing: balance };
}

/**
 * The monthly ledger for a financial year, like the Excel "Ledger" sheet: collections by method, expenses,
 * the operating cash surplus (collections less expenses) and its running total.
 */
export async function monthlyLedger(db: Db, actor: Actor, fy: string) {
	authorize(actor, 'billing.manage');
	return cashByMonth(db, fyMonths(fy));
}

/** The monthly ledger rows for any run of consecutive months (YYYY-MM, oldest first). */
export async function cashByMonth(db: Db, months: string[]) {
	const flows = await cashFlows(
		db,
		`${months[0]}-01`,
		addDays(`${months.at(-1)}-28`, 4).slice(0, 7) + '-01'
	);
	let cumulative = 0;
	return months.map((month) => {
		const own = flows.filter((r) => monthOf(r.date) === month);
		const net = (filter: (r: (typeof own)[number]) => boolean) =>
			own.filter(filter).reduce((s, r) => s + r.debit - r.credit, 0);
		const cash = net((r) => r.sourceType === 'payment' && r.code === 'cash');
		const upi = net((r) => r.sourceType === 'payment' && r.code === 'bank');
		const expenses = -net((r) => r.sourceType === 'expense') || 0;
		const refunds = -net((r) => r.kind === 'refund') || 0;
		const surplus = cash + upi - expenses - refunds;
		cumulative += surplus;
		return { month, cash, upi, collected: cash + upi, expenses, refunds, surplus, cumulative };
	});
}

/** Owner money in and out, deposits and opening balances. */
export async function capitalRegister(db: Db, actor: Actor, f: ReportFilters) {
	authorize(actor, 'billing.manage');
	const { from, to } = range(f);
	return db
		.select({
			id: moneyMovement.id,
			movedOn: moneyMovement.movedOn,
			kind: moneyMovement.kind,
			amount: moneyMovement.amountPaise,
			method: moneyMovement.method,
			owner: userProfile.displayName,
			note: moneyMovement.note
		})
		.from(moneyMovement)
		.leftJoin(userProfile, eq(userProfile.userId, moneyMovement.ownerUserId))
		.where(
			and(
				gte(moneyMovement.movedOn, from),
				lt(moneyMovement.movedOn, to),
				ne(moneyMovement.kind, 'refund')
			)
		)
		.orderBy(asc(moneyMovement.movedOn), asc(moneyMovement.createdAt));
}

/** Who owes, with the date of their oldest unpaid bill. */
export async function duesRegister(db: Db, actor: Actor) {
	const owing = await payersWithDues(db, actor);
	if (!owing.payers.length) return [];
	const parties = owing.payers.map((p) => p.party);
	const open = await db
		.select({ id: bill.id, party: bill.party, serviceFrom: bill.serviceFrom })
		.from(bill)
		.where(inArray(bill.party, parties))
		.orderBy(asc(bill.serviceFrom));
	const totals = await billTotals(
		db,
		open.map((b) => b.id)
	);
	const labels = await partyLabels(db, parties);
	return owing.payers.map((p) => {
		const unpaid = open.filter((b) => b.party === p.party && totals.get(b.id)!.due > 0);
		return {
			party: p.party,
			payer: p.name,
			members:
				labels
					.get(p.party)
					?.members.map((m) => m.fullName)
					.join(', ') ?? '',
			bills: unpaid.length,
			oldest: unpaid[0]?.serviceFrom ?? null,
			due: p.due
		};
	});
}

// ─── Attendance and memberships ──────────────────────────────────────────────

/** Classes attended and missed per member in a period, from their own batch's rosters. */
export async function attendanceRegister(db: Db, actor: Actor, f: ReportFilters) {
	authorize(actor, 'billing.manage');
	const { from, to } = range(f);
	const rows = await db
		.select({
			memberId: member.id,
			fullName: member.fullName,
			category: member.category,
			batchName: batch.name,
			present: sql<number>`count(*) filter (where ${attendance.status} = 'present')::int`,
			absent: sql<number>`count(*) filter (where ${attendance.status} = 'absent' and ${classSession.status} <> 'cancelled')::int`,
			lastPresent: sql<
				string | null
			>`max(${attendance.date}) filter (where ${attendance.status} = 'present')`
		})
		.from(member)
		.leftJoin(batch, eq(batch.id, member.defaultBatchId))
		.leftJoin(
			attendance,
			and(eq(attendance.memberId, member.id), gte(attendance.date, from), lt(attendance.date, to))
		)
		.leftJoin(classSession, eq(classSession.id, attendance.sessionId))
		.where(and(...memberFilters(f)))
		.groupBy(member.id, member.fullName, member.category, batch.name)
		// Members who have left still show for the periods they came in.
		.having(sql`bool_or(${member.status} = 'active') or count(${attendance.memberId}) > 0`)
		.orderBy(asc(member.fullName));
	return rows;
}

/** Every plan with its package, rate, dates and (for monthly plans) how far it is paid. */
export async function membershipRegister(db: Db, actor: Actor, f: ReportFilters) {
	authorize(actor, 'billing.manage');
	const today = studioToday();
	const plans = await db
		.select({
			id: membership.id,
			kind: membership.kind,
			packageId: membership.packageId,
			nameEn: pkg.nameEn,
			nameHi: pkg.nameHi,
			customRate: membership.customRatePaise,
			startDate: membership.startDate,
			endedOn: membership.endedOn
		})
		.from(membership)
		.innerJoin(pkg, eq(pkg.id, membership.packageId))
		.where(
			and(
				f.packageId ? eq(membership.packageId, f.packageId) : undefined,
				// Plans that ran at some point in the period.
				everRan(),
				f.to ? lte(membership.startDate, f.to) : undefined,
				f.from
					? sql`(${membership.endedOn} is null or ${membership.endedOn} > ${f.from})`
					: undefined
			)
		)
		.orderBy(asc(membership.startDate));
	if (!plans.length) return [];
	const ids = plans.map((p) => p.id);
	const people = await db
		.select({
			membershipId: membershipMember.membershipId,
			fullName: member.fullName,
			category: member.category,
			defaultBatchId: member.defaultBatchId
		})
		.from(membershipMember)
		.innerJoin(member, eq(member.id, membershipMember.memberId))
		.where(inArray(membershipMember.membershipId, ids));
	const periods = await db
		.select()
		.from(membershipPeriod)
		.where(inArray(membershipPeriod.membershipId, ids));
	return plans
		.map((p) => {
			const own = people.filter((x) => x.membershipId === p.id);
			const ownPeriods = periods.filter((x) => x.membershipId === p.id);
			const paidUntil =
				p.kind === 'monthly'
					? (coverageOn(ownPeriods, today)?.to ??
						ownPeriods
							.map((x) => x.to)
							.sort()
							.at(-1) ??
						null)
					: null;
			return {
				...p,
				members: own.map((x) => x.fullName).join(', '),
				people: own,
				running: !p.endedOn || p.endedOn > today,
				paidUntil: paidUntil ? addDays(paidUntil, -1) : null
			};
		})
		.filter((p) =>
			// Group and batch must describe the same person on a shared plan.
			p.people.some(
				(x) =>
					(!f.category || x.category === f.category) &&
					(!f.batchId || x.defaultBatchId === f.batchId)
			)
		);
}
