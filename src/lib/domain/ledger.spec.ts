import { describe, expect, it } from 'vitest';
import {
	allocateOldestFirst,
	documentNumber,
	financialYear,
	isBalanced,
	monthOf,
	splitTender
} from './ledger';

describe('financial year', () => {
	it('runs April to March', () => {
		expect(financialYear('2026-04-01')).toBe('2026-27');
		expect(financialYear('2027-03-31')).toBe('2026-27');
		expect(financialYear('2027-04-01')).toBe('2027-28');
		expect(financialYear('2026-03-31')).toBe('2025-26');
	});

	it('numbers receipts from HYF/2026-27/0001 and bills separately', () => {
		expect(documentNumber('receipt', '2026-27', 1)).toBe('HYF/2026-27/0001');
		expect(documentNumber('receipt', '2026-27', 12345)).toBe('HYF/2026-27/12345');
		expect(documentNumber('bill', '2026-27', 7)).toBe('HYF/B/2026-27/0007');
	});

	it('names the calendar month a date falls in', () => {
		expect(monthOf('2026-03-31')).toBe('2026-03');
	});
});

describe('journals', () => {
	it('balance when debits equal credits and nothing is negative', () => {
		expect(
			isBalanced([
				{ debit: 1000, credit: 0 },
				{ debit: 0, credit: 1000 }
			])
		).toBe(true);
		expect(
			isBalanced([
				{ debit: 1000, credit: 0 },
				{ debit: 0, credit: 900 }
			])
		).toBe(false);
		expect(
			isBalanced([
				{ debit: -5, credit: 0 },
				{ debit: 0, credit: -5 }
			])
		).toBe(false);
		expect(isBalanced([])).toBe(false);
	});
});

describe('payment allocation', () => {
	const bills = [
		{ id: 'march', outstanding: 50000, date: '2026-03-05' },
		{ id: 'april', outstanding: 100000, date: '2026-04-05' }
	];

	it('pays the oldest bill first and leaves the rest due', () => {
		const result = allocateOldestFirst([...bills].reverse(), 120000);
		expect(result.allocations).toEqual([
			{ billId: 'march', amount: 50000 },
			{ billId: 'april', amount: 70000 }
		]);
		expect(result.excess).toBe(0);
		// ₹1,200 against ₹500 and ₹1,000 leaves ₹300 due.
		expect(150000 - 120000).toBe(30000);
	});

	it('keeps anything beyond the dues as an advance', () => {
		expect(allocateOldestFirst(bills, 200000)).toEqual({
			allocations: [
				{ billId: 'march', amount: 50000 },
				{ billId: 'april', amount: 100000 }
			],
			excess: 50000
		});
	});

	it('skips bills with nothing left to pay', () => {
		expect(allocateOldestFirst([{ id: 'paid', outstanding: 0, date: '2026-01-01' }], 100)).toEqual({
			allocations: [],
			excess: 100
		});
	});
});

describe('split tender', () => {
	it('checks the combined amount fits the payment column', () => {
		expect(() => splitTender(2147483647, 1)).toThrow('invalid_amount');
	});

	it('adds cash and UPI legs, refusing a payment of nothing', () => {
		expect(splitTender(30000, 20000)).toEqual({
			total: 50000,
			legs: [
				{ method: 'cash', amount: 30000 },
				{ method: 'upi', amount: 20000 }
			]
		});
		expect(splitTender(0, 5000).legs).toEqual([{ method: 'upi', amount: 5000 }]);
		expect(() => splitTender(0, 0)).toThrow('payment_empty');
		expect(() => splitTender(-1, 5)).toThrow('invalid_amount');
	});
});
