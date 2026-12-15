import { and, asc, desc, eq, gt, ilike, inArray, or } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { allocation, bill, family, member, moneyMovement, payment, paymentLeg } from '../db/schema';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import { allocateOldestFirst, splitTender, type Allocation } from '#lib/domain/ledger.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { billTotals, lockParty, openBills } from './bills';
import { authorize, RuleError } from './errors';
import {
	assertOpen,
	creditOf,
	nextDocumentNumber,
	postJournal,
	reverseJournal,
	type Party
} from './ledger';

export type PaymentInput = {
	/** Made by the owner's device: a retried save returns the first receipt. */
	opId: string;
	party: Party;
	receivedOn: StudioDate;
	cashPaise: number;
	upiPaise: number;
	/** Owner's own choice of bills; otherwise the oldest are settled first. */
	allocations?: Allocation[];
	note?: string | null;
};

/** A payer's name for documents: the family name, or the member's name. */
export async function partyLabel(db: Db, party: Party) {
	const [type, id] = party.split(':');
	if (type === 'family') {
		const [found] = await db.select({ name: family.name }).from(family).where(eq(family.id, id));
		const people = await db
			.select({ id: member.id, fullName: member.fullName })
			.from(member)
			.where(eq(member.familyId, id))
			.orderBy(asc(member.fullName));
		return { name: found ? `${found.name} family` : party, members: people };
	}
	const [found] = await db
		.select({ id: member.id, fullName: member.fullName })
		.from(member)
		.where(eq(member.id, id));
	return { name: found?.fullName ?? party, members: found ? [found] : [] };
}

/** The payer a member's bills go to. */
export async function partyOfMember(db: Db, memberId: string): Promise<Party> {
	const [found] = await db
		.select({ familyId: member.familyId })
		.from(member)
		.where(eq(member.id, memberId));
	if (!found) throw new RuleError('not_found');
	return found.familyId ? `family:${found.familyId}` : `member:${memberId}`;
}

function tender(cash: number, upi: number) {
	try {
		return splitTender(cash, upi);
	} catch (e) {
		throw new RuleError((e as Error).message, 'cashPaise');
	}
}

export async function recordPayment(database: Database, actor: Actor, input: PaymentInput) {
	authorize(actor, 'billing.manage');
	const { total, legs } = tender(input.cashPaise, input.upiPaise);

	return database.transaction(async (tx) => {
		await lockParty(tx, input.party);
		const [earlier] = await tx.select().from(payment).where(eq(payment.opId, input.opId));
		if (earlier) return earlier;
		await assertOpen(tx, input.receivedOn);

		const receiptNumber = await nextDocumentNumber(tx, 'receipt', input.receivedOn);
		const [created] = await tx
			.insert(payment)
			.values({
				opId: input.opId,
				receiptNumber,
				party: input.party,
				receivedOn: input.receivedOn,
				totalPaise: total,
				note: input.note?.trim() || null,
				snapshot: {},
				createdBy: actor.userId
			})
			.returning();

		const open = await openBills(tx, input.party);
		let chosen: Allocation[];
		if (input.allocations?.length) {
			chosen = input.allocations.filter((a) => a.amount !== 0);
			const sum = chosen.reduce((s, a) => s + a.amount, 0);
			const fits = chosen.every((a) => {
				const target = open.find((b) => b.id === a.billId);
				return target && Number.isInteger(a.amount) && a.amount > 0 && a.amount <= target.due;
			});
			if (!fits || sum > total) throw new RuleError('over_allocation');
		} else {
			chosen = allocateOldestFirst(
				open.map((b) => ({ id: b.id, outstanding: b.due, date: b.serviceFrom })),
				total
			).allocations;
		}
		const allocated = chosen.reduce((s, a) => s + a.amount, 0);
		const excess = total - allocated;

		const journalId = await postJournal(tx, actor, {
			date: input.receivedOn,
			kind: 'payment',
			sourceType: 'payment',
			sourceId: created.id,
			memo: receiptNumber,
			lines: [
				...legs.map((l) => ({ account: l.method === 'cash' ? 'cash' : 'bank', debit: l.amount })),
				{ account: 'receivables', party: input.party, credit: allocated },
				{ account: 'customer_advances', party: input.party, credit: excess }
			]
		});
		await tx
			.insert(paymentLeg)
			.values(
				legs.map((l) => ({ paymentId: created.id, method: l.method, amountPaise: l.amount }))
			);
		if (chosen.length) {
			await tx.insert(allocation).values(
				chosen.map((a) => ({
					billId: a.billId,
					paymentId: created.id,
					source: 'payment' as const,
					amountPaise: a.amount,
					journalId
				}))
			);
		}

		const payer = await partyLabel(tx, input.party);
		const snapshot = {
			receiptNumber,
			receivedOn: input.receivedOn,
			payer: payer.name,
			members: payer.members.map((m) => m.fullName),
			legs,
			total,
			bills: chosen.map((a) => {
				const b = open.find((o) => o.id === a.billId)!;
				return { number: b.number, serviceFrom: b.serviceFrom, amount: a.amount };
			}),
			credit: excess,
			note: input.note?.trim() || null
		};
		const [saved] = await tx
			.update(payment)
			.set({ snapshot, journalId })
			.where(eq(payment.id, created.id))
			.returning();
		await audit(tx, actor, {
			action: 'payment.record',
			entity: 'payment',
			entityId: created.id,
			data: { receiptNumber, total, party: input.party }
		});
		return saved;
	});
}

/** Cancels a payment by reversing its entries today. Its receipt number is never reused. */
export async function voidPayment(
	database: Database,
	actor: Actor,
	paymentId: string,
	reason: string,
	today: StudioDate = studioToday()
) {
	authorize(actor, 'billing.manage');
	if (!reason.trim()) throw new RuleError('reason_required', 'reason');
	await database.transaction(async (tx) => {
		const [found] = await tx.select().from(payment).where(eq(payment.id, paymentId));
		if (!found) throw new RuleError('not_found');
		await lockParty(tx, found.party);
		const [current] = await tx.select().from(payment).where(eq(payment.id, paymentId));
		if (current.voidedAt) throw new RuleError('already_voided');

		const settled = await tx
			.select()
			.from(allocation)
			.where(and(eq(allocation.paymentId, paymentId), eq(allocation.source, 'payment')));
		const allocated = settled.reduce((s, a) => s + a.amountPaise, 0);
		// The part that became credit must still be there to take back.
		if ((await creditOf(tx, found.party)) < found.totalPaise - allocated) {
			throw new RuleError('credit_already_used');
		}
		const journalId = await reverseJournal(tx, actor, found.journalId!, today, reason.trim());
		if (settled.length) {
			await tx.insert(allocation).values(
				settled.map((a) => ({
					billId: a.billId,
					paymentId,
					source: 'void' as const,
					amountPaise: -a.amountPaise,
					journalId
				}))
			);
		}
		await tx
			.update(payment)
			.set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: reason.trim() })
			.where(eq(payment.id, paymentId));
		await audit(tx, actor, {
			action: 'payment.void',
			entity: 'payment',
			entityId: paymentId,
			reason: reason.trim()
		});
	});
}

/** Gives back unused credit in cash or from the bank. */
export async function refundCredit(
	database: Database,
	actor: Actor,
	input: {
		party: Party;
		amountPaise: number;
		method: 'cash' | 'bank';
		date: StudioDate;
		reason: string;
	}
) {
	authorize(actor, 'billing.manage');
	if (!input.reason.trim()) throw new RuleError('reason_required', 'reason');
	if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
		throw new RuleError('invalid_amount', 'amountPaise');
	}
	await database.transaction(async (tx) => {
		await lockParty(tx, input.party);
		if ((await creditOf(tx, input.party)) < input.amountPaise) {
			throw new RuleError('not_enough_credit');
		}
		const [movement] = await tx
			.insert(moneyMovement)
			.values({
				kind: 'refund',
				movedOn: input.date,
				amountPaise: input.amountPaise,
				method: input.method,
				party: input.party,
				note: input.reason.trim(),
				createdBy: actor.userId
			})
			.returning({ id: moneyMovement.id });
		const journalId = await postJournal(tx, actor, {
			date: input.date,
			kind: 'refund',
			sourceType: 'money_movement',
			sourceId: movement.id,
			memo: input.reason.trim(),
			lines: [
				{ account: 'customer_advances', party: input.party, debit: input.amountPaise },
				{ account: input.method, credit: input.amountPaise }
			]
		});
		await tx.update(moneyMovement).set({ journalId }).where(eq(moneyMovement.id, movement.id));
		await audit(tx, actor, {
			action: 'credit.refund',
			entity: 'money_movement',
			entityId: movement.id,
			reason: input.reason.trim(),
			data: { party: input.party, amount: input.amountPaise }
		});
	});
}

type Snapshot = { members?: { id: string; fullName: string }[] };

/** Everything about one payer: bills with what's paid and due, payments, credit. */
export async function payerSummary(db: Db, actor: Actor, party: Party) {
	authorize(actor, 'billing.manage');
	const bills = await db
		.select()
		.from(bill)
		.where(eq(bill.party, party))
		.orderBy(asc(bill.serviceFrom), asc(bill.number));
	const totals = await billTotals(
		db,
		bills.map((b) => b.id)
	);
	const rows = bills.map((b) => {
		const t = totals.get(b.id)!;
		return {
			id: b.id,
			number: b.number,
			kind: b.kind,
			serviceFrom: b.serviceFrom,
			serviceTo: b.serviceTo,
			members: (b.snapshot as Snapshot).members ?? [],
			...t,
			state: t.due <= 0 ? ('paid' as const) : t.paid > 0 ? ('partial' as const) : ('due' as const)
		};
	});
	const payments = await db
		.select()
		.from(payment)
		.where(eq(payment.party, party))
		.orderBy(desc(payment.receivedOn), desc(payment.receiptNumber));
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
	return {
		party,
		...(await partyLabel(db, party)),
		bills: rows,
		payments: payments.map((p) => ({ ...p, legs: legs.filter((l) => l.paymentId === p.id) })),
		due: rows.reduce((s, b) => s + Math.max(b.due, 0), 0),
		credit: await creditOf(db, party)
	};
}

/** Payers to pick from when recording a payment, with what each owes. */
export async function findPayers(db: Db, actor: Actor, search: string) {
	authorize(actor, 'billing.manage');
	const text = search.trim();
	const people = await db
		.select({
			id: member.id,
			fullName: member.fullName,
			familyId: member.familyId,
			familyName: family.name
		})
		.from(member)
		.leftJoin(family, eq(family.id, member.familyId))
		.where(
			text
				? or(ilike(member.fullName, `%${text}%`), ilike(family.name, `%${text}%`))
				: eq(member.status, 'active')
		)
		.orderBy(asc(member.fullName))
		.limit(30);
	const parties = new Map<Party, { party: Party; name: string; members: string[] }>();
	for (const p of people) {
		const party = p.familyId ? `family:${p.familyId}` : `member:${p.id}`;
		const entry = parties.get(party) ?? {
			party,
			name: p.familyName ? `${p.familyName} family` : p.fullName,
			members: []
		};
		entry.members.push(p.fullName);
		parties.set(party, entry);
	}
	return [...parties.values()];
}

/** Payers who owe something, largest first. */
export async function payersWithDues(db: Db, actor: Actor) {
	authorize(actor, 'billing.manage');
	const rows = await db
		.select({ party: bill.party, id: bill.id })
		.from(bill)
		.where(gt(bill.issuedOn, '1900-01-01'));
	const totals = await billTotals(
		db,
		rows.map((r) => r.id)
	);
	const due = new Map<Party, number>();
	for (const r of rows) {
		const d = totals.get(r.id)!.due;
		if (d > 0) due.set(r.party, (due.get(r.party) ?? 0) + d);
	}
	const result = [];
	for (const [party, amount] of due) {
		result.push({ party, due: amount, name: (await partyLabel(db, party)).name });
	}
	return result.sort((a, b) => b.due - a.due);
}
