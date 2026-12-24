import { billLabel, methodLabel } from '#lib/components/app/money.ts';
import type { DocumentModel } from '#lib/documents/render.ts';
import { upiLink } from '#lib/documents/pdf.ts';
import { formatDate } from '#lib/format.ts';
import { formatRupees } from '#lib/domain/pricing.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { m } from '#lib/paraglide/messages.js';
import type { billDocument, receiptDocument } from '#lib/server/services/documents.ts';
import type { portalStatement } from '#lib/server/services/portal.ts';

export type BillDoc = Awaited<ReturnType<typeof billDocument>>;
export type ReceiptDoc = Awaited<ReturnType<typeof receiptDocument>>;

const plain = (date: string) => formatDate(date, { weekday: undefined });

/** A bill as printed, the same for owners and families. */
export function billModel(bill: BillDoc): DocumentModel {
	return {
		heading: m.doc_bill(),
		number: bill.number,
		numberLabel: m.doc_number(),
		date: plain(bill.issuedOn),
		dateLabel: m.doc_date(),
		studio: {
			name: bill.studio.name,
			lines: [bill.studio.address, bill.studio.phone].filter(Boolean)
		},
		toLabel: m.doc_bill_to(),
		to: {
			name: bill.payer.name,
			lines: [m.doc_for({ names: bill.snapshot.members.map((p) => p.fullName).join(', ') })]
		},
		columns: [m.doc_details(), m.doc_amount()],
		rows: [
			{
				label: billLabel(bill),
				detail: getLocale() === 'hi' ? bill.snapshot.package.nameHi : bill.snapshot.package.nameEn,
				amount: formatRupees(bill.total)
			}
		],
		totals: [
			{ label: m.doc_total(), amount: formatRupees(bill.total) },
			{ label: m.doc_paid(), amount: formatRupees(bill.paid) },
			{ label: m.doc_due(), amount: formatRupees(Math.max(bill.due, 0)), strong: true }
		],
		stamp:
			bill.state === 'cancelled'
				? { text: m.doc_stamp_void(), tone: 'void' }
				: bill.state === 'paid'
					? { text: m.doc_stamp_paid(), tone: 'paid' }
					: { text: m.doc_stamp_due(), tone: 'due' },
		notes: bill.adjusted ? [m.doc_adjusted()] : [],
		qr:
			bill.due > 0 && bill.studio.upiId
				? {
						payload: upiLink({
							upiId: bill.studio.upiId,
							payee: bill.studio.upiName || bill.studio.name,
							amountPaise: bill.due,
							note: bill.number
						}),
						caption: m.doc_qr_caption({ amount: formatRupees(bill.due) })
					}
				: undefined,
		footer: m.doc_footer(),
		pageLabel: (page: number, total: number) => m.doc_page({ page, total })
	};
}

/** A receipt as printed, the same for owners and families. */
export function receiptModel(receipt: ReceiptDoc): DocumentModel {
	const s = receipt.snapshot;
	return {
		heading: m.doc_receipt(),
		number: receipt.receiptNumber,
		numberLabel: m.doc_number(),
		date: plain(receipt.receivedOn),
		dateLabel: m.doc_date(),
		studio: {
			name: receipt.studio.name,
			lines: [receipt.studio.address, receipt.studio.phone].filter(Boolean)
		},
		toLabel: m.doc_received_from(),
		to: { name: s.payer, lines: s.members.length ? [s.members.join(', ')] : [] },
		columns: [m.doc_details(), m.doc_amount()],
		rows: [
			...s.bills.map((b) => ({
				label: m.doc_pays_bill({ number: b.number, date: plain(b.serviceFrom) }),
				amount: formatRupees(b.amount)
			})),
			...(s.credit > 0 ? [{ label: m.doc_kept_credit(), amount: formatRupees(s.credit) }] : [])
		],
		totals: [
			...s.legs.map((l) => ({ label: methodLabel[l.method](), amount: formatRupees(l.amount) })),
			{ label: m.doc_received(), amount: formatRupees(s.total), strong: true }
		],
		stamp: receipt.voidedAt
			? { text: m.doc_stamp_void(), tone: 'void' }
			: { text: m.doc_stamp_paid(), tone: 'paid' },
		notes: [
			...(s.note ? [s.note] : []),
			...(receipt.voidedAt
				? [
						receipt.replacement
							? m.doc_corrected({ number: receipt.replacement.receiptNumber })
							: m.doc_voided({ reason: receipt.voidReason ?? '' })
					]
				: [])
		],
		footer: m.doc_footer(),
		pageLabel: (page: number, total: number) => m.doc_page({ page, total })
	};
}

export type StatementDoc = Awaited<ReturnType<typeof portalStatement>>;

/** A payer's statement: every bill and payment by date, then what's billed, paid, due and ahead. */
export function statementModel(s: StatementDoc, today: string): DocumentModel {
	const payments = s.payments.filter((p) => !p.voidedAt);
	const paid = payments.reduce((sum, p) => sum + p.totalPaise, 0);
	const refunded = s.refunds.reduce((sum, r) => sum + r.amountPaise, 0);
	const lines = [
		...s.bills.map((b) => ({
			on: b.serviceFrom,
			label: billLabel(b),
			detail: m.doc_statement_bill({ number: b.number }),
			amount: formatRupees(b.total)
		})),
		...payments.map((p) => ({
			on: p.receivedOn,
			label: plain(p.receivedOn),
			detail: m.doc_statement_paid({ number: p.receiptNumber }),
			amount: `− ${formatRupees(p.totalPaise)}`
		})),
		...s.refunds.map((r) => ({
			on: r.movedOn,
			label: plain(r.movedOn),
			detail: m.statement_refund(),
			amount: formatRupees(r.amountPaise)
		}))
	].sort((a, b) => a.on.localeCompare(b.on));
	return {
		heading: m.doc_statement(),
		number: s.name,
		numberLabel: m.doc_account(),
		date: plain(today),
		dateLabel: m.doc_as_of(),
		studio: { name: s.studio.name, lines: [s.studio.address, s.studio.phone].filter(Boolean) },
		toLabel: m.doc_bill_to(),
		to: {
			name: s.name,
			lines: s.members.length ? [s.members.map((p) => p.fullName).join(', ')] : []
		},
		columns: [m.doc_details(), m.doc_amount()],
		rows: lines.map(({ label, detail, amount }) => ({ label, detail, amount })),
		totals: [
			{ label: m.doc_billed(), amount: formatRupees(s.bills.reduce((t, b) => t + b.total, 0)) },
			{ label: m.doc_paid_total(), amount: formatRupees(paid) },
			...(refunded > 0
				? [
						{ label: m.statement_refunded(), amount: formatRupees(refunded) },
						{ label: m.statement_net(), amount: formatRupees(paid - refunded) }
					]
				: []),
			...(s.credit > 0 ? [{ label: m.doc_advance(), amount: formatRupees(s.credit) }] : []),
			{ label: m.doc_due(), amount: formatRupees(s.due), strong: true }
		],
		notes: [],
		footer: m.doc_footer(),
		pageLabel: (page: number, total: number) => m.doc_page({ page, total })
	};
}
