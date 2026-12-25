import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
	allocation,
	bill,
	charge,
	journal,
	member,
	membership,
	membershipMember,
	pkg
} from '../db/schema';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { addDays } from '#lib/format.ts';
import { creditOf, firstOpenDay, nextDocumentNumber, postJournal, type Party } from './ledger';
import { studioDetails } from './studio';
import { partyLabel } from './parties';

export type BillKind = 'day' | 'visit' | 'month';

export type ChargeInput = {
	membershipId: string;
	kind: BillKind;
	/** The studio date the charge belongs to (the class day, or a month's first day). */
	date: StudioDate;
	amountPaise: number;
	/** Month bills: the paid period, and its end (exclusive). */
	periodId?: string;
	serviceTo?: StudioDate;
	/** Visit bills: whose single class this is. */
	memberId?: string;
	note?: string | null;
	/** When the money side is entered, if not on `date` (its month may be locked by now). */
	postOn?: StudioDate;
};

/** Serializes money changes for one payer: bills, payments and credit. */
export async function lockParty(db: Db, party: Party) {
	await db.execute(sql`select pg_advisory_xact_lock(hashtext(${'party:' + party}))`);
}

function billKey(input: ChargeInput) {
	if (input.kind === 'month') return `month:${input.periodId}`;
	if (input.kind === 'visit') return `visit:${input.membershipId}:${input.memberId}:${input.date}`;
	return `day:${input.membershipId}:${input.date}`;
}

/** The bill a charge belongs on, issued (numbered, with a fixed snapshot) the first time. */
async function billFor(db: Db, input: ChargeInput) {
	const key = billKey(input);
	const [existing] = await db.select().from(bill).where(eq(bill.key, key));
	if (existing) return existing;

	const [plan] = await db
		.select({
			kind: membership.kind,
			party: membership.party,
			nameEn: pkg.nameEn,
			nameHi: pkg.nameHi,
			packageId: pkg.id
		})
		.from(membership)
		.innerJoin(pkg, eq(pkg.id, membership.packageId))
		.where(eq(membership.id, input.membershipId));
	const people = await db
		.select({ id: member.id, fullName: member.fullName, category: member.category })
		.from(membershipMember)
		.innerJoin(member, eq(member.id, membershipMember.memberId))
		.where(eq(membershipMember.membershipId, input.membershipId))
		.orderBy(asc(member.fullName));
	const billed = input.kind === 'visit' ? people.filter((p) => p.id === input.memberId) : people;
	const party = plan.party;
	const payer = await partyLabel(db, party);
	const serviceTo = input.serviceTo ?? addDays(input.date, 1);
	// Always the payer before the bill number, so two saves can't each wait for the other.
	await lockParty(db, party);
	const [created] = await db
		.insert(bill)
		.values({
			key,
			number: await nextDocumentNumber(db, 'bill', input.date),
			membershipId: input.membershipId,
			kind: input.kind,
			serviceFrom: input.date,
			serviceTo,
			issuedOn: input.date,
			party,
			snapshot: {
				members: billed,
				package: { id: plan.packageId, nameEn: plan.nameEn, nameHi: plan.nameHi },
				plan: plan.kind,
				serviceFrom: input.date,
				serviceTo,
				// Fixed at issue, so later renames or new studio details don't change old bills.
				payer: { name: payer.name, members: payer.members.map((p) => p.fullName) },
				studio: await studioDetails(db)
			}
		})
		.returning();
	return created;
}

/**
 * Posts a charge (or a negative correction) as a line on its bill, with the journal
 * Receivables ↔ Fee income, then settles the bill against the payer's money: a bill that
 * went down below what was paid releases the difference to credit, and a bill that went
 * up uses any credit the payer has.
 */
export async function postCharge(db: Db, actor: Actor, input: ChargeInput) {
	if (input.amountPaise === 0) return;
	const target = await billFor(db, input);
	await lockParty(db, target.party);
	const amount = input.amountPaise;
	const postOn = input.postOn ?? input.date;
	await postJournal(db, actor, {
		date: postOn,
		kind: amount > 0 ? 'fee' : 'fee_correction',
		sourceType: 'bill',
		sourceId: target.id,
		memo: input.note ?? null,
		lines:
			amount > 0
				? [
						{ account: 'receivables', party: target.party, debit: amount },
						{ account: 'fee_income', credit: amount }
					]
				: [
						{ account: 'fee_income', debit: -amount },
						{ account: 'receivables', party: target.party, credit: -amount }
					]
	});
	await db.insert(charge).values({
		membershipId: input.membershipId,
		date: input.date,
		kind: input.kind,
		billId: target.id,
		amountPaise: amount,
		note: input.note ?? null,
		createdBy: actor.userId
	});
	await settleBill(db, actor, target.id, postOn);
}

/** What a bill comes to, what has been settled on it, and what is still due. */
export async function billTotals(db: Db, billIds: string[]) {
	const result = new Map<string, { total: number; paid: number; due: number }>();
	const totals = new Map<string, number>();
	const paid = new Map<string, number>();
	// In slices, so a long history stays well inside the database's parameter limit.
	for (let i = 0; i < billIds.length; i += 1000) {
		const ids = billIds.slice(i, i + 1000);
		const [charged, settled] = await Promise.all([
			db
				.select({ billId: charge.billId, total: sql<number>`sum(${charge.amountPaise})::int` })
				.from(charge)
				.where(inArray(charge.billId, ids))
				.groupBy(charge.billId),
			db
				.select({
					billId: allocation.billId,
					paid: sql<number>`sum(${allocation.amountPaise})::int`
				})
				.from(allocation)
				.where(inArray(allocation.billId, ids))
				.groupBy(allocation.billId)
		]);
		for (const row of charged) totals.set(row.billId, row.total);
		for (const row of settled) paid.set(row.billId, row.paid);
	}
	for (const id of billIds) {
		const total = totals.get(id) ?? 0;
		const settled = paid.get(id) ?? 0;
		result.set(id, { total, paid: settled, due: total - settled });
	}
	return result;
}

/** How a bill stands. One whose fee was taken off altogether is cancelled, not paid. */
export function billState(t: { total: number; paid: number; due: number }) {
	if (t.total === 0) return 'cancelled' as const;
	return t.due <= 0 ? ('paid' as const) : t.paid > 0 ? ('partial' as const) : ('due' as const);
}

/**
 * When money paid beyond a bill's total becomes credit: from `date` on, but never before it was
 * paid, so a correction dated in an earlier month can't show an advance nobody had given yet.
 */
async function releases(db: Db, billId: string, total: number, date: StudioDate) {
	const settled = await db
		.select({ on: journal.postingDate, amount: allocation.amountPaise })
		.from(allocation)
		.leftJoin(journal, eq(journal.id, allocation.journalId))
		.where(eq(allocation.billId, billId));
	const days = settled.map((s) => (s.on && s.on > date ? s.on : date));
	const paidBy = (day: StudioDate) =>
		settled.reduce((sum, s, i) => (days[i] <= day ? sum + s.amount : sum), 0);
	const order = [...new Set([date, ...days])].sort();
	const parts: { date: StudioDate; amount: number }[] = [];
	let released = 0;
	for (const [i, day] of order.entries()) {
		// What stays spare from this day on, whatever was taken back later.
		const spare = Math.min(...order.slice(i).map(paidBy)) - total - released;
		if (spare <= 0) continue;
		released += spare;
		parts.push({ date: day, amount: spare });
	}
	return parts;
}

/** Keeps a bill and the payer's credit in step (see postCharge). */
export async function settleBill(db: Db, actor: Actor, billId: string, date: StudioDate) {
	const [target] = await db.select().from(bill).where(eq(bill.id, billId));
	const { total, due } = (await billTotals(db, [billId])).get(billId)!;
	if (due < 0) {
		// Paid more than it now costs: the difference becomes the payer's credit.
		for (const part of await releases(db, billId, total, date)) {
			const journalId = await postJournal(db, actor, {
				date: await firstOpenDay(db, part.date),
				kind: 'credit_release',
				sourceType: 'bill',
				sourceId: billId,
				lines: [
					{ account: 'receivables', party: target.party, debit: part.amount },
					{ account: 'customer_advances', party: target.party, credit: part.amount }
				]
			});
			await db
				.insert(allocation)
				.values({ billId, source: 'release', amountPaise: -part.amount, journalId });
		}
	} else if (due > 0) {
		// Credit is used no earlier than it existed: a backdated charge takes today's credit
		// today, so past month-end balances stay as they were.
		const today = studioToday();
		const on = date > today ? date : today;
		const available = Math.min(
			await creditOf(db, target.party),
			await creditOf(db, target.party, on)
		);
		const use = Math.min(due, available);
		if (use > 0) {
			const journalId = await postJournal(db, actor, {
				date: on,
				kind: 'credit_apply',
				sourceType: 'bill',
				sourceId: billId,
				lines: [
					{ account: 'customer_advances', party: target.party, debit: use },
					{ account: 'receivables', party: target.party, credit: use }
				]
			});
			await db.insert(allocation).values({ billId, source: 'credit', amountPaise: use, journalId });
		}
	}
}

/** A payer's bills with money still due, oldest first. */
export async function openBills(db: Db, party: Party) {
	const bills = await db
		.select()
		.from(bill)
		.where(eq(bill.party, party))
		.orderBy(asc(bill.serviceFrom), asc(bill.number));
	const totals = await billTotals(
		db,
		bills.map((b) => b.id)
	);
	return bills.map((b) => ({ ...b, ...totals.get(b.id)! })).filter((b) => b.due > 0);
}

/** Uses a payer's credit on their open bills, oldest first (after an advance is paid). */
export async function applyCreditToOpenBills(db: Db, actor: Actor, party: Party, date: StudioDate) {
	for (const open of await openBills(db, party)) {
		if ((await creditOf(db, party)) <= 0) break;
		await settleBill(db, actor, open.id, date);
	}
}
