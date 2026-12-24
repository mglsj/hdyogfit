import type { StudioDate } from './calendar';

// ─── Periods and numbering ───────────────────────────────────────────────────

/** The Indian financial year a date falls in, April to March: "2026-27". */
export function financialYear(date: StudioDate): string {
	const [y, m] = date.split('-').map(Number);
	const start = m >= 4 ? y : y - 1;
	return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The calendar month a date falls in, "2026-03": the unit owners lock. */
export function monthOf(date: StudioDate): string {
	return date.slice(0, 7);
}

export type DocumentType = 'bill' | 'receipt';

/** Receipts run HYF/2026-27/0001 and bills HYF/B/2026-27/0001, each restarting every April. */
export function documentNumber(type: DocumentType, year: string, n: number): string {
	const serial = String(n).padStart(4, '0');
	return type === 'receipt' ? `HYF/${year}/${serial}` : `HYF/B/${year}/${serial}`;
}

// ─── Journals ────────────────────────────────────────────────────────────────

export type Amounts = { debit: number; credit: number };

/** A journal is valid when it has lines, no negative sides, and debits equal credits. */
export function isBalanced(lines: readonly Amounts[]): boolean {
	if (lines.length < 2) return false;
	let debit = 0;
	let credit = 0;
	for (const line of lines) {
		if (!Number.isInteger(line.debit) || !Number.isInteger(line.credit)) return false;
		if (line.debit < 0 || line.credit < 0) return false;
		debit += line.debit;
		credit += line.credit;
	}
	return debit === credit && debit > 0;
}

// ─── Payments ────────────────────────────────────────────────────────────────

export type OpenBill = { id: string; outstanding: number; date: StudioDate };
export type Allocation = { billId: string; amount: number };

/** Settles the oldest bills first; whatever is left over becomes an advance (credit). */
export function allocateOldestFirst(bills: readonly OpenBill[], amount: number) {
	const allocations: Allocation[] = [];
	let left = amount;
	const oldestFirst = [...bills].sort(
		(a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
	);
	for (const bill of oldestFirst) {
		if (left <= 0) break;
		if (bill.outstanding <= 0) continue;
		const paid = Math.min(bill.outstanding, left);
		allocations.push({ billId: bill.id, amount: paid });
		left -= paid;
	}
	return { allocations, excess: left };
}

export type TenderMethod = 'cash' | 'upi';

/** One payment can be part cash, part UPI. */
export function splitTender(cashPaise: number, upiPaise: number) {
	for (const amount of [cashPaise, upiPaise]) {
		if (!Number.isInteger(amount) || amount < 0) throw new Error('invalid_amount');
	}
	const legs: { method: TenderMethod; amount: number }[] = [];
	if (cashPaise > 0) legs.push({ method: 'cash', amount: cashPaise });
	if (upiPaise > 0) legs.push({ method: 'upi', amount: upiPaise });
	if (legs.length === 0) throw new Error('payment_empty');
	const total = cashPaise + upiPaise;
	if (total > 2147483647) throw new Error('invalid_amount');
	return { total, legs };
}
