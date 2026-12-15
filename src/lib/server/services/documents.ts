import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { allocation, bill, charge, payment } from '../db/schema';
import type { Actor } from '#lib/domain/permissions.ts';
import { billTotals } from './bills';
import { authorize, RuleError } from './errors';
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
 */
export async function billDocument(db: Db, actor: Actor, billId: string) {
	authorize(actor, 'billing.manage');
	const [found] = await db.select().from(bill).where(eq(bill.id, billId));
	if (!found) throw new RuleError('not_found');
	const snapshot = found.snapshot as BillSnapshot;
	const totals = (await billTotals(db, [billId])).get(billId)!;
	const changes = await db
		.select({ amount: charge.amountPaise })
		.from(charge)
		.where(eq(charge.billId, billId));
	const settlements = await db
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
		.orderBy(asc(allocation.createdAt));
	const payer: { name: string; members: string[] } =
		snapshot.payer ??
		(await partyLabel(db, found.party).then((l) => ({
			name: l.name,
			members: l.members.map((p) => p.fullName)
		})));
	return {
		id: found.id,
		number: found.number,
		kind: found.kind,
		issuedOn: found.issuedOn,
		serviceFrom: found.serviceFrom,
		serviceTo: found.serviceTo,
		party: found.party,
		payer,
		snapshot,
		adjusted: changes.length > 1,
		...totals,
		settlements,
		studio: snapshot.studio ?? (await studioDetails(db))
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
	authorize(actor, 'billing.manage');
	const [found] = await db.select().from(payment).where(eq(payment.id, paymentId));
	if (!found) throw new RuleError('not_found');
	const snapshot = found.snapshot as ReceiptSnapshot;
	return {
		id: found.id,
		receiptNumber: found.receiptNumber,
		receivedOn: found.receivedOn,
		party: found.party,
		total: found.totalPaise,
		voidedAt: found.voidedAt,
		voidReason: found.voidReason,
		snapshot,
		studio: snapshot.studio ?? (await studioDetails(db))
	};
}
