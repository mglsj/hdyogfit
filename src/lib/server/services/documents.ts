import { asc, eq } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { allocation, bill, charge, payment, studioSetting } from '../db/schema';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { billTotals } from './bills';
import { authorize, RuleError } from './errors';
import { partyLabel } from './payments';

export const STUDIO_FIELDS = ['name', 'address', 'phone', 'upiId', 'upiName'] as const;
export type StudioDetails = Record<(typeof STUDIO_FIELDS)[number], string>;

const DEFAULTS: StudioDetails = {
	name: 'Heeradhan YogFit',
	address: '',
	phone: '',
	upiId: '',
	upiName: 'Heeradhan YogFit'
};

/** Studio details printed on bills and receipts. */
export async function studioDetails(db: Db): Promise<StudioDetails> {
	const rows = await db.select().from(studioSetting);
	const details = { ...DEFAULTS };
	for (const row of rows) {
		if ((STUDIO_FIELDS as readonly string[]).includes(row.key)) {
			details[row.key as keyof StudioDetails] = row.value;
		}
	}
	return details;
}

export async function saveStudioDetails(
	database: Database,
	actor: Actor,
	values: Partial<StudioDetails>
) {
	authorize(actor, 'billing.manage');
	const upiId = values.upiId?.trim();
	if (upiId && !/^[\w.-]{2,}@[a-zA-Z][\w.-]*$/.test(upiId)) {
		throw new RuleError('invalid_upi', 'upiId');
	}
	await database.transaction(async (tx) => {
		for (const key of STUDIO_FIELDS) {
			const value = values[key]?.trim();
			if (value === undefined) continue;
			await tx
				.insert(studioSetting)
				.values({ key, value })
				.onConflictDoUpdate({ target: studioSetting.key, set: { value } });
		}
		await audit(tx, actor, {
			action: 'studio.update',
			entity: 'studio_setting',
			entityId: 'studio'
		});
	});
}

type BillSnapshot = {
	members: { id: string; fullName: string }[];
	package: { nameEn: string; nameHi: string };
	plan: 'per_class' | 'monthly';
};

/** What a bill document shows: fixed details from issue, plus what's paid and due now. */
export async function billDocument(db: Db, actor: Actor, billId: string) {
	authorize(actor, 'billing.manage');
	const [found] = await db.select().from(bill).where(eq(bill.id, billId));
	if (!found) throw new RuleError('not_found');
	const totals = (await billTotals(db, [billId])).get(billId)!;
	const changes = await db
		.select({ amount: charge.amountPaise })
		.from(charge)
		.where(eq(charge.billId, billId));
	const receipts = await db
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
	return {
		id: found.id,
		number: found.number,
		kind: found.kind,
		issuedOn: found.issuedOn,
		serviceFrom: found.serviceFrom,
		serviceTo: found.serviceTo,
		party: found.party,
		payer: await partyLabel(db, found.party),
		snapshot: found.snapshot as BillSnapshot,
		adjusted: changes.length > 1,
		...totals,
		settlements: receipts,
		studio: await studioDetails(db)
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
};

export async function receiptDocument(db: Db, actor: Actor, paymentId: string) {
	authorize(actor, 'billing.manage');
	const [found] = await db.select().from(payment).where(eq(payment.id, paymentId));
	if (!found) throw new RuleError('not_found');
	return {
		id: found.id,
		receiptNumber: found.receiptNumber,
		receivedOn: found.receivedOn,
		party: found.party,
		total: found.totalPaise,
		voidedAt: found.voidedAt,
		voidReason: found.voidReason,
		snapshot: found.snapshot as ReceiptSnapshot,
		studio: await studioDetails(db)
	};
}
