import type { StudioDate } from './calendar';

/** The twelve months of a financial year, "2026-27" → 2026-04 … 2027-03. */
export function fyMonths(fy: string): string[] {
	const start = Number(fy.slice(0, 4));
	return Array.from({ length: 12 }, (_, i) => {
		const month = ((3 + i) % 12) + 1;
		const year = month >= 4 ? start : start + 1;
		return `${year}-${String(month).padStart(2, '0')}`;
	});
}

/** The first day of the year and the first day after it. */
export function fyBounds(fy: string): { from: StudioDate; to: StudioDate } {
	const start = Number(fy.slice(0, 4));
	return { from: `${start}-04-01`, to: `${start + 1}-04-01` };
}

export type CellState = 'paid' | 'partial' | 'due' | 'upcoming' | 'break';

/**
 * One member's month in the annual fee matrix, in the owners' Excel words: paid, part
 * paid, due, upcoming (a monthly member's month still to come) or break (no fees in a
 * month they could have come). Blank before joining, or for months to come without a
 * monthly plan.
 */
export function matrixCell(c: {
	month: string;
	currentMonth: string;
	joinedMonth: string;
	billed: number;
	paid: number;
	hasBills?: boolean;
	onMonthlyPlan: boolean;
	active: boolean;
}): CellState | null {
	if (c.billed > 0 || c.hasBills) {
		if (c.paid >= c.billed) return 'paid';
		return c.paid > 0 ? 'partial' : 'due';
	}
	if (c.month < c.joinedMonth) return null;
	if (c.month >= c.currentMonth) return c.onMonthlyPlan && c.active ? 'upcoming' : null;
	return 'break';
}
