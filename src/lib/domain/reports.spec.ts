import { describe, expect, it } from 'vitest';
import { fyBounds, fyMonths, matrixCell } from './reports';

describe('financial year months', () => {
	it('lists April to March', () => {
		expect(fyMonths('2026-27')).toEqual([
			'2026-04',
			'2026-05',
			'2026-06',
			'2026-07',
			'2026-08',
			'2026-09',
			'2026-10',
			'2026-11',
			'2026-12',
			'2027-01',
			'2027-02',
			'2027-03'
		]);
		expect(fyBounds('2026-27')).toEqual({ from: '2026-04-01', to: '2027-04-01' });
	});
});

describe('fee matrix cells', () => {
	const base = {
		month: '2026-06',
		currentMonth: '2026-08',
		joinedMonth: '2026-01',
		onMonthlyPlan: false,
		active: true
	};

	it('reads paid, part paid and due from the month’s bills', () => {
		expect(matrixCell({ ...base, billed: 1000, paid: 1000 })).toBe('paid');
		expect(matrixCell({ ...base, billed: 1000, paid: 400 })).toBe('partial');
		expect(matrixCell({ ...base, billed: 1000, paid: 0 })).toBe('due');
		// A bill corrected to nothing after a payment still counts as settled.
		expect(matrixCell({ ...base, billed: 0, paid: 0, hasBills: true })).toBe('paid');
	});

	it('marks a month with no fees as a break once they had joined, blank before', () => {
		expect(matrixCell({ ...base, billed: 0, paid: 0 })).toBe('break');
		expect(matrixCell({ ...base, billed: 0, paid: 0, joinedMonth: '2026-07' })).toBe(null);
	});

	it('shows months still to come as upcoming for monthly members, blank otherwise', () => {
		const later = { ...base, month: '2026-10', billed: 0, paid: 0 };
		expect(matrixCell({ ...later, onMonthlyPlan: true })).toBe('upcoming');
		expect(matrixCell(later)).toBe(null);
		expect(matrixCell({ ...later, month: '2026-08', onMonthlyPlan: true })).toBe('upcoming');
	});

	it('leaves months after someone left blank', () => {
		expect(
			matrixCell({
				...base,
				month: '2026-10',
				billed: 0,
				paid: 0,
				active: false,
				onMonthlyPlan: true
			})
		).toBe(null);
		expect(matrixCell({ ...base, billed: 0, paid: 0, active: false })).toBe('break');
	});
});
