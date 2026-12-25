import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	allocation,
	bill,
	family,
	journal,
	member,
	membership,
	membershipMember,
	moneyMovement,
	payment,
	paymentLeg
} from '../db/schema';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import { allocateOldestFirst, splitTender, type Allocation } from '#lib/domain/ledger.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { billState, billTotals, lockParty, openBills } from './bills';
import { authorize, RuleError } from './errors';
import {
	assertCreditCovered,
	assertOpen,
	creditOf,
	creditsOf,
	firstOpenDay,
	lockedForSave,
	lockOperation,
	nextDocumentNumber,
	postJournal,
	partyOfMember,
	type Party
} from './ledger';

export type PaymentInput = {
	/** Made by the owner's device: a retried save returns the first receipt. */
	opId: string;
	party: Party;
	receivedOn: StudioDate;
	cashPaise: number;
	upiPaise: number;
	/** Selected bills, oldest first. Omit to pay all open bills in order. */
	billIds?: string[];
	/** Explicit splits, including an empty list to keep everything as advance. */
	allocations?: Allocation[];
	note?: string | null;
	/** Whose payment it is, when it was recorded for a person and not for a payer. */
	memberId?: string;
};

import { partyLabel, partyLabels } from './parties';
import { studioDetails } from './studio';
export { partyLabel } from './parties';
export { partyOfMember } from './ledger';

function tender(cash: number, upi: number) {
	try {
		return splitTender(cash, upi);
	} catch (e) {
		throw new RuleError((e as Error).message, 'cashPaise');
	}
}

export async function recordPayment(database: Database, actor: Actor, input: PaymentInput) {
	authorize(actor, 'billing.manage');
	return database.transaction(async (tx) => {
		await lockOperation(tx, input.opId, 'payment');
		await lockParty(tx, input.party);
		return savePayment(tx, actor, input);
	});
}

/** More than one family could mean this payment: whoever records it must say which. */
export class PayerUnclearError extends RuleError {
	constructor(readonly payers: { payer: Party; name: string; duePaise: number }[]) {
		super('payer_unclear', 'payer');
	}
}

/** Other families who pay for a plan of this member that still runs or has fees due. */
async function otherPayers(tx: Db, memberId: string, own: Party, on: StudioDate) {
	const paid = await tx
		.select({ id: membership.id, party: membership.party, endedOn: membership.endedOn })
		.from(membership)
		.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
		.where(and(eq(membershipMember.memberId, memberId), ne(membership.party, own)));
	const found = new Set<Party>();
	for (const plan of paid) {
		if (found.has(plan.party)) continue;
		const matters =
			!plan.endedOn ||
			plan.endedOn > on ||
			(await openBills(tx, plan.party)).some((b) => b.membershipId === plan.id);
		if (matters) found.add(plan.party);
	}
	return [...found].sort();
}

/**
 * The same, for whoever pays for this member at the moment it is saved. When another family
 * pays for their plan, `payer` says which of them this money is from.
 */
export async function recordMemberPayment(
	database: Database,
	actor: Actor,
	{ memberId, payer, ...input }: Omit<PaymentInput, 'party'> & { memberId: string; payer?: Party }
) {
	authorize(actor, 'billing.manage');
	return database.transaction(async (tx) => {
		await lockOperation(tx, input.opId, 'payment');
		// Held, so they can't move to another family until the payment is in.
		await tx
			.select({ id: member.id })
			.from(member)
			.where(eq(member.id, memberId))
			.for('no key update');
		// A retry of one already saved needs no answer, and may have settled what made it unclear.
		const [saved] = await tx
			.select({ party: payment.party })
			.from(payment)
			.where(eq(payment.opId, input.opId));
		if (saved) return savePayment(tx, actor, { ...input, memberId, party: payer ?? saved.party });

		const own = await partyOfMember(tx, memberId);
		const parties = [own, ...(await otherPayers(tx, memberId, own, input.receivedOn))];
		if (!payer && parties.length > 1) {
			const [names, dues] = [await partyLabels(tx, parties), await summariesOf(tx, parties)];
			throw new PayerUnclearError(
				parties.map((p, i) => ({ payer: p, name: names.get(p)!.name, duePaise: dues[i].due }))
			);
		}
		const party = payer ?? own;
		if (!parties.includes(party)) throw new RuleError('payer_unknown', 'payer');
		await lockParty(tx, party);
		return savePayment(tx, actor, { ...input, memberId, party });
	});
}

// Keep the choice, including bills the money didn't reach, alongside the receipt.
function paymentChoice(input: Omit<PaymentInput, 'party'>, replaces?: string) {
	if (replaces) return `correction:${replaces}`;
	if (input.billIds && input.allocations) throw new RuleError('over_allocation');
	if (input.billIds) return 'bills:' + JSON.stringify([...new Set(input.billIds)].sort());
	if (input.allocations) {
		return JSON.stringify(input.allocations.map((a) => [a.billId, a.amount]).sort());
	}
	return 'oldest';
}

async function previousPayment(tx: Db, input: PaymentInput | PaymentCorrection, replaces?: string) {
	const [earlier] = await tx.select().from(payment).where(eq(payment.opId, input.opId));
	if (!earlier) return;
	const legs = await tx.select().from(paymentLeg).where(eq(paymentLeg.paymentId, earlier.id));
	const paid = (method: string) => legs.find((l) => l.method === method)?.amountPaise ?? 0;
	const kept = earlier.snapshot as { choice?: string; memberId?: string };
	const memberId = 'party' in input ? input.memberId : undefined;
	const same =
		(!memberId || !kept.memberId || kept.memberId === memberId) &&
		(!('party' in input) || earlier.party === input.party) &&
		earlier.receivedOn === input.receivedOn &&
		earlier.note === (input.note?.trim() || null) &&
		paid('cash') === input.cashPaise &&
		paid('upi') === input.upiPaise &&
		kept.choice === paymentChoice(input, replaces);
	if (!same) throw new RuleError('request_used');
	return earlier;
}

async function savePayment(tx: Db, actor: Actor, input: PaymentInput) {
	return (await previousPayment(tx, input)) ?? insertPayment(tx, actor, input);
}

/** How a payment being corrected was used: what each bill got, and what stayed as advance. */
type EarlierUse = { paymentId: string; bills: Allocation[]; advance: number };

/** Writes a payment, its receipt and what it settles. The payer must be locked. */
async function insertPayment(tx: Db, actor: Actor, input: PaymentInput, earlier?: EarlierUse) {
	const choice = paymentChoice(input, earlier?.paymentId);
	const { total, legs } = tender(input.cashPaise, input.upiPaise);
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
	if (input.billIds) {
		if (!input.billIds.length) throw new RuleError('choose_bills');
		const selected = new Set(input.billIds);
		chosen = [];
		let left = total;
		for (const b of open) {
			if (!left) break;
			if (!selected.has(b.id)) continue;
			const amount = Math.min(b.due, left);
			chosen.push({ billId: b.id, amount });
			left -= amount;
		}
		if (!chosen.length) throw new RuleError('bills_already_paid');
	} else if (input.allocations) {
		chosen = input.allocations.filter((a) => a.amount !== 0);
		const sum = chosen.reduce((s, a) => s + a.amount, 0);
		const fits = chosen.every((a) => {
			const target = open.find((b) => b.id === a.billId);
			return target && Number.isInteger(a.amount) && a.amount > 0 && a.amount <= target.due;
		});
		const distinct = new Set(chosen.map((a) => a.billId)).size === chosen.length;
		if (!distinct || !fits || sum > total) throw new RuleError('over_allocation');
	} else {
		// Money to fill a gap in the payer's advance first goes there, not to bills.
		const gap = Math.max(0, -(await creditOf(tx, input.party)));
		if (gap > total) throw new RuleError('credit_already_used');
		const given = new Map<string, number>();
		let left = total - gap;
		/** Gives money to these bills, oldest first, up to a limit for each. */
		const give = (bills: typeof open, limit: (b: (typeof open)[number]) => number) => {
			const { allocations } = allocateOldestFirst(
				bills.map((b) => ({ id: b.id, outstanding: limit(b), date: b.serviceFrom })),
				left
			);
			for (const a of allocations) {
				given.set(a.billId, (given.get(a.billId) ?? 0) + a.amount);
				left -= a.amount;
			}
		};
		const stillDue = (b: (typeof open)[number]) => b.due - (given.get(b.id) ?? 0);
		if (earlier) {
			// A corrected payment keeps the owner's split: the same amounts to the same bills
			// and the same advance. Only money beyond that goes further, to those bills first.
			const had = new Map(earlier.bills.map((a) => [a.billId, a.amount]));
			const same = open.filter((b) => had.has(b.id));
			give(same, (b) => Math.min(b.due, had.get(b.id)!));
			const advance = Math.min(left, Math.max(0, earlier.advance - gap));
			left -= advance;
			give(same, stillDue);
		}
		give(open, stillDue);
		chosen = [...given].map(([billId, amount]) => ({ billId, amount }));
	}
	const allocated = chosen.reduce((s, a) => s + a.amount, 0);
	const excess = total - allocated;
	const service = new Map(open.map((b) => [b.id, b.serviceFrom]));
	const later = chosen.filter((a) => service.get(a.billId)! > input.receivedOn);
	const reserved = later.reduce((sum, a) => sum + a.amount, 0);

	const journalId = await postJournal(tx, actor, {
		date: input.receivedOn,
		kind: 'payment',
		sourceType: 'payment',
		sourceId: created.id,
		memo: receiptNumber,
		lines: [
			...legs.map((l) => ({ account: l.method === 'cash' ? 'cash' : 'bank', debit: l.amount })),
			{ account: 'receivables', party: input.party, credit: allocated - reserved },
			{ account: 'customer_advances', party: input.party, credit: excess + reserved }
		]
	});
	await tx
		.insert(paymentLeg)
		.values(legs.map((l) => ({ paymentId: created.id, method: l.method, amountPaise: l.amount })));
	// Reserve these amounts now, but settle receivables only when the charges exist.
	const applications = new Map<string, string>();
	for (const a of later) {
		const applied = await postJournal(tx, actor, {
			date: await firstOpenDay(tx, service.get(a.billId)!),
			kind: 'credit_apply',
			sourceType: 'payment',
			sourceId: created.id,
			memo: receiptNumber,
			lines: [
				{ account: 'customer_advances', party: input.party, debit: a.amount },
				{ account: 'receivables', party: input.party, credit: a.amount }
			]
		});
		applications.set(a.billId, applied);
	}
	if (chosen.length) {
		await tx.insert(allocation).values(
			chosen.map((a) => ({
				billId: a.billId,
				paymentId: created.id,
				source: 'payment' as const,
				amountPaise: a.amount,
				journalId: applications.get(a.billId) ?? journalId
			}))
		);
	}

	const payer = await partyLabel(tx, input.party);
	const snapshot = {
		choice,
		memberId: input.memberId,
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
		note: input.note?.trim() || null,
		studio: await studioDetails(tx)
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
		const found = await lockPayment(tx, paymentId);
		await undoPayment(tx, actor, found, reason.trim(), today);
		await assertCreditCovered(tx, found.party);
		await audit(tx, actor, {
			action: 'payment.void',
			entity: 'payment',
			entityId: paymentId,
			reason: reason.trim()
		});
	});
}

export type PaymentCorrection = Pick<
	PaymentInput,
	'opId' | 'receivedOn' | 'cashPaise' | 'upiPaise' | 'note'
>;

/**
 * Corrects a payment that was entered wrong: the old receipt is cancelled and a new one
 * takes its place in the same step, split between bills and advance as before.
 */
export async function correctPayment(
	database: Database,
	actor: Actor,
	paymentId: string,
	input: PaymentCorrection,
	today: StudioDate = studioToday()
) {
	authorize(actor, 'billing.manage');
	return database.transaction(async (tx) => {
		await lockOperation(tx, input.opId, 'payment');
		const earlier = await previousPayment(tx, input, paymentId);
		if (earlier) return earlier;
		const found = await lockPayment(tx, paymentId);
		// Undone on its own day, so that day's cash is right; today when its month is locked.
		const on = (await lockedForSave(tx, found.receivedOn)) ? today : found.receivedOn;
		const use = await undoPayment(tx, actor, found, 'Corrected', on);
		const saved = await insertPayment(tx, actor, { ...input, party: found.party }, use);
		await assertCreditCovered(tx, found.party);
		await tx.update(payment).set({ replacedById: saved.id }).where(eq(payment.id, paymentId));
		await audit(tx, actor, {
			action: 'payment.correct',
			entity: 'payment',
			entityId: saved.id,
			data: {
				replaces: found.receiptNumber,
				receiptNumber: saved.receiptNumber,
				from: found.totalPaise,
				total: saved.totalPaise,
				party: found.party
			}
		});
		return saved;
	});
}

/** A payment that still stands, with its payer locked. */
async function lockPayment(tx: Db, paymentId: string) {
	const [found] = await tx.select().from(payment).where(eq(payment.id, paymentId));
	if (!found) throw new RuleError('not_found');
	await lockParty(tx, found.party);
	const [current] = await tx.select().from(payment).where(eq(payment.id, paymentId));
	if (current.voidedAt) throw new RuleError('already_voided');
	return current;
}

/** Undo each settlement no earlier than its posting and keep the split for corrections. */
async function undoPayment(
	tx: Db,
	actor: Actor,
	found: typeof payment.$inferSelect,
	reason: string,
	date: StudioDate
) {
	const paymentId = found.id;
	const settled = await tx
		.select({
			billId: allocation.billId,
			amountPaise: allocation.amountPaise,
			journalId: allocation.journalId,
			on: journal.postingDate
		})
		.from(allocation)
		.leftJoin(journal, eq(journal.id, allocation.journalId))
		.where(and(eq(allocation.paymentId, paymentId), eq(allocation.source, 'payment')));
	// Take back from each bill only what is still paid on it: if a bill went down after
	// this payment, the difference was moved to credit and must come back from there.
	const paidNow = await billTotals(
		tx,
		settled.map((a) => a.billId)
	);
	const fromBills = settled.map((a) => {
		const totals = paidNow.get(a.billId)!;
		const amount = Math.max(0, Math.min(a.amountPaise, totals.paid));
		totals.paid -= amount;
		return { ...a, amount };
	});
	const fromReceivables = fromBills.reduce((sum, b) => sum + b.amount, 0);
	const fromCredit = found.totalPaise - fromReceivables;
	const voided = fromBills.filter((b) => b.amount > 0);
	let reserved = 0;
	for (const b of voided) {
		if (!b.journalId || b.journalId === found.journalId || !b.on) continue;
		reserved += b.amount;
		b.journalId = await postJournal(tx, actor, {
			date: await firstOpenDay(tx, b.on > date ? b.on : date),
			kind: 'reversal',
			sourceType: 'payment',
			sourceId: paymentId,
			memo: reason,
			reversesId: b.journalId,
			lines: [
				{ account: 'receivables', party: found.party, debit: b.amount },
				{ account: 'customer_advances', party: found.party, credit: b.amount }
			]
		});
	}
	const legs = await tx.select().from(paymentLeg).where(eq(paymentLeg.paymentId, paymentId));
	const journalId = await postJournal(tx, actor, {
		date,
		kind: 'payment_void',
		sourceType: 'payment',
		sourceId: paymentId,
		memo: reason,
		reversesId: found.journalId,
		lines: [
			{ account: 'receivables', party: found.party, debit: fromReceivables - reserved },
			{ account: 'customer_advances', party: found.party, debit: fromCredit + reserved },
			...legs.map((l) => ({
				account: l.method === 'cash' ? 'cash' : 'bank',
				credit: l.amountPaise
			}))
		]
	});
	if (voided.length) {
		await tx.insert(allocation).values(
			voided.map((b) => ({
				billId: b.billId,
				paymentId,
				source: 'void' as const,
				amountPaise: -b.amount,
				journalId: b.journalId === found.journalId ? journalId : (b.journalId ?? journalId)
			}))
		);
	}
	await tx
		.update(payment)
		.set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: reason })
		.where(eq(payment.id, paymentId));
	return { paymentId, bills: voided, advance: fromCredit } satisfies EarlierUse;
}

/** Gives back unused credit in cash or from the bank. */
export async function refundCredit(
	database: Database,
	actor: Actor,
	input: {
		/** Made by the owner's device, so a retried refund isn't paid out twice. */
		opId: string;
		party: Party;
		amountPaise: number;
		method: 'cash' | 'bank';
		date: StudioDate;
		reason: string;
	}
) {
	authorize(actor, 'billing.manage');
	await database.transaction(async (tx) => {
		await lockOperation(tx, input.opId, 'movement');
		await lockParty(tx, input.party);
		const [earlier] = await tx
			.select()
			.from(moneyMovement)
			.where(eq(moneyMovement.opId, input.opId));
		if (earlier) {
			const same =
				earlier.kind === 'refund' &&
				earlier.party === input.party &&
				earlier.amountPaise === input.amountPaise &&
				earlier.method === input.method &&
				earlier.note === input.reason.trim();
			// The date is ours, not the owner's: a retry just after midnight is the same refund.
			if (!same) throw new RuleError('request_used');
			return;
		}
		if (!input.reason.trim()) throw new RuleError('reason_required', 'reason');
		if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
			throw new RuleError('invalid_amount', 'amountPaise');
		}
		if ((await creditOf(tx, input.party)) < input.amountPaise) {
			throw new RuleError('not_enough_credit');
		}
		const [movement] = await tx
			.insert(moneyMovement)
			.values({
				opId: input.opId,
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
		await assertCreditCovered(tx, input.party, 'not_enough_credit');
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
	return summaryOf(db, party);
}

/** A payer's bills, payments, due and credit, for callers that have already checked access. */
export async function summaryOf(db: Db, party: Party) {
	const [summary] = await summariesOf(db, [party]);
	return summary;
}

/** Scope the queries to authorized payers before combining their histories. */
export async function summariesOf(db: Db, parties: Party[]) {
	if (!parties.length) return [];
	const [bills, payments, refunds, labels, credits] = await Promise.all([
		db
			.select()
			.from(bill)
			.where(inArray(bill.party, parties))
			.orderBy(asc(bill.serviceFrom), asc(bill.number)),
		db
			.select()
			.from(payment)
			.where(inArray(payment.party, parties))
			.orderBy(desc(payment.receivedOn), desc(payment.receiptNumber)),
		db
			.select({
				party: moneyMovement.party,
				movedOn: moneyMovement.movedOn,
				amountPaise: moneyMovement.amountPaise
			})
			.from(moneyMovement)
			.where(and(eq(moneyMovement.kind, 'refund'), inArray(moneyMovement.party, parties)))
			.orderBy(desc(moneyMovement.movedOn)),
		partyLabels(db, parties),
		creditsOf(db, parties)
	]);
	const [totals, legs] = await Promise.all([
		billTotals(
			db,
			bills.map((b) => b.id)
		),
		payments.length
			? db
					.select()
					.from(paymentLeg)
					.where(
						inArray(
							paymentLeg.paymentId,
							payments.map((p) => p.id)
						)
					)
			: []
	]);
	return parties.map((party) => {
		const rows = bills
			.filter((b) => b.party === party)
			.map((b) => {
				const t = totals.get(b.id)!;
				return {
					id: b.id,
					number: b.number,
					kind: b.kind,
					serviceFrom: b.serviceFrom,
					serviceTo: b.serviceTo,
					members: (b.snapshot as Snapshot).members ?? [],
					...t,
					state: billState(t)
				};
			});

		return {
			party,
			...labels.get(party)!,
			bills: rows,
			refunds: refunds
				.filter((r) => r.party === party)
				.map(({ movedOn, amountPaise }) => ({ movedOn, amountPaise })),
			payments: payments
				.filter((p) => p.party === party)
				.map((p) => ({ ...p, legs: legs.filter((l) => l.paymentId === p.id) })),
			due: rows.reduce((s, b) => s + Math.max(b.due, 0), 0),
			credit: credits.get(party) ?? 0
		};
	});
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

/** Payers who owe something, largest first, worked out in the database. */
export async function payersWithDues(db: Db, actor: Actor, limit?: number) {
	authorize(actor, 'billing.manage');
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
	const rows = (await db.execute(sql`
		with bill_due as (
			select b.party,
				coalesce((select sum(c.amount_paise) from charge c where c.bill_id = b.id), 0)
				- coalesce((select sum(a.amount_paise) from allocation a where a.bill_id = b.id), 0) as due
			from bill b
		)
		select party, sum(due)::int as due from bill_due where due > 0
		group by party order by sum(due) desc
	`)) as unknown as { rows: { party: string; due: number }[] };
	const owing = rows.rows.map((r) => ({
		party: r.party,
		due: Number(r.due)
	}));
	const shown = limit === undefined ? owing : owing.slice(0, limit);
	const labels = await partyLabels(
		db,
		shown.map((o) => o.party)
	);
	return {
		count: owing.length,
		payers: shown.map((o) => ({ ...o, name: labels.get(o.party)!.name }))
	};
}
