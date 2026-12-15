import { it, expect } from 'vitest';
import { fitColumns, fitText, pageLayout } from './table-layout';

it('allows more rows under the compact heading and keeps an empty report printable', () => {
	expect(pageLayout(0).pages).toHaveLength(1);
	expect(pageLayout(33).pages).toHaveLength(1);
	expect(pageLayout(68).pages.map((p) => [p.start, p.end])).toEqual([
		[0, 33],
		[33, 67],
		[67, 68]
	]);
	expect(pageLayout(22, true).pages.map((p) => p.end)).toEqual([21, 22]);
});

it('fits the longest prefix with an ellipsis without splitting Hindi characters', () => {
	const measure = (s: string) => s.length * 10;
	expect(fitText('abcd', 40, measure)).toBe('abcd');
	expect(fitText('abcd', 30, measure)).toBe('ab…');
	expect(fitText('abcd', 9, measure)).toBe('');
	expect(fitText('सीमा', 20, measure)).toBe('…');
});

it('gives dates, money and kept columns their full width and lets only free text shrink', () => {
	const columns = [
		{ key: 'name', label: 'Name', kind: 'text' as const, width: 20 },
		{ key: 'date', label: 'Date', kind: 'date' as const },
		{ key: 'receipt', label: 'Receipt', kind: 'text' as const, keep: true },
		{ key: 'amount', label: 'Amount', kind: 'money' as const }
	];
	// Plenty of room: everything fits as measured, spare space goes to the columns.
	const roomy = fitColumns(columns, [300, 150, 200, 120], 1000);
	expect(roomy.scale).toBe(1);
	expect(roomy.widths[1]).toBeGreaterThanOrEqual(150 + 20);
	expect(roomy.widths.reduce((a, b) => a + b)).toBeCloseTo(1000);

	// Tight: the name gives way, the others keep their full measured width.
	const tight = fitColumns(columns, [600, 150, 200, 120], 700);
	expect(tight.scale).toBe(1);
	expect(tight.widths.slice(1)).toEqual([170, 220, 140]);
	expect(tight.widths[0]).toBeCloseTo(170);

	// Too tight even for that: everything shrinks together, nothing is cut.
	const tiny = fitColumns(columns, [600, 150, 200, 120], 400);
	expect(tiny.scale).toBeLessThan(1);
	expect(tiny.widths.reduce((a, b) => a + b)).toBeCloseTo(400);
	expect(tiny.widths[1]).toBeCloseTo(170 * tiny.scale);
});
