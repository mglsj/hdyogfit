import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { allocation, bill, charge, payment } from '../db/schema';
import type { Actor } from '#lib/domain/permissions.ts';
import { billState, billTotals } from './bills';
import { authorize, ForbiddenError, RuleError } from './errors';
import { assertClientParty, clientParties, namesGranted } from './portal';
import { partyLabel } from './parties';
import { studioDetails, type StudioDetails } from './studio';

type BillSnapshot = {
	members: { id: string; fullName: string }[];
	package: { nameEn: string; nameHi: string };
	plan: 'per_class' | 'monthly';
	payer?: { name: string; members: string[] };
	studio?: StudioDetails;
};

/**
 * What a bill document shows: who it was for and the studio details as they were when it
 * was issued, plus what's paid and due now. (Bills issued before snapshots carried these
 * fall back to today's details.)
 *
 * A bill can name a child whose plan another family pays for. Their parent sees the bill and
 * what is due on it, but nothing about that family: not its people, account or payments.
 */
export async function billDocument(db: Db, actor: Actor, billId: string) {
	if (actor.role !== 'client') authorize(actor, 'billing.manage');
	const [found] = await db.select().from(bill).where(eq(bill.id, billId));
	// A client may open a bill naming someone they were granted, and nothing else.
	if (actor.role === 'client' && (!found || !namesGranted(actor, found.snapshot)))
		throw new ForbiddenError('portal.bill');
	if (!found) throw new RuleError('not_found');
	const { payer: issuedTo, studio: issuedBy, ...snapshot } = found.snapshot as BillSnapshot;
	const own = actor.role !== 'client' || (await clientParties(db, actor)).includes(found.party);
	const [amounts, changes, settlements] = await Promise.all([
		billTotals(db, [billId]),
		db.select({ amount: charge.amountPaise }).from(charge).where(eq(charge.billId, billId)),
		db
			.select({
				id: payment.id,
				receiptNumber: payment.receiptNumber,
				receivedOn: payment.receivedOn,
				amount: allocation.amountPaise,
				source: allocation.source
			})
			.from(allocation)
			.leftJoin(payment, eq(payment.id, allocation.paymentId))
			.where(eq(allocation.billId, billId))
			.orderBy(asc(allocation.createdAt))
	]);

	const payer: { name: string; members: string[] } = !own
		? {
				name: snapshot.members
					.filter((p) => actor.memberIds.includes(p.id))
					.map((p) => p.fullName)
					.join(', '),
				members: []
			}
		: (issuedTo ??
			(await partyLabel(db, found.party).then((l) => ({
				name: l.name,
				members: l.members.map((p) => p.fullName)
			}))));
	return {
		id: found.id,
		number: found.number,
		kind: found.kind,
		issuedOn: found.issuedOn,
		serviceFrom: found.serviceFrom,
		serviceTo: found.serviceTo,
		/** Blank when another family pays. */
		party: own ? found.party : '',
		payer,
		snapshot,
		adjusted: changes.length > 1,
		...amounts.get(billId)!,
		state: billState(amounts.get(billId)!),
		settlements: own ? settlements : [],
		studio: issuedBy ?? (await studioDetails(db))
	};
}

type ReceiptSnapshot = {
	payer: string;
	members: string[];
	legs: { method: 'cash' | 'upi'; amount: number }[];
	total: number;
	bills: { number: string; serviceFrom: string; amount: number }[];
	credit: number;
	note: string | null;
	studio?: StudioDetails;
};

export async function receiptDocument(db: Db, actor: Actor, paymentId: string) {
	if (actor.role !== 'client') authorize(actor, 'billing.manage');
	const [found] = await db.select().from(payment).where(eq(payment.id, paymentId));
	// A client may open receipts of payers they may see, and nothing else.
	if (actor.role === 'client') {
		if (!found) throw new ForbiddenError('portal.receipt');
		await assertClientParty(db, actor, found.party);
	}
	if (!found) throw new RuleError('not_found');
	const snapshot = found.snapshot as ReceiptSnapshot;
	const [replacement] = found.replacedById
		? await db
				.select({ id: payment.id, receiptNumber: payment.receiptNumber })
				.from(payment)
				.where(eq(payment.id, found.replacedById))
		: [];
	return {
		id: found.id,
		receiptNumber: found.receiptNumber,
		receivedOn: found.receivedOn,
		party: found.party,
		total: found.totalPaise,
		voidedAt: found.voidedAt,
		voidReason: found.voidReason,
		replacement: replacement ?? null,
		snapshot,
		studio: snapshot.studio ?? (await studioDetails(db))
	};
}
