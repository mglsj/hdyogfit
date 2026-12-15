import { it, expect } from 'vitest';
import { columnWidths, fitText, pageLayout } from './table-layout';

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

it('fits relative and default widths into the printable area', () => {
	expect(
		columnWidths(
			[
				{ key: 'a', label: 'A', kind: 'text', width: 21 },
				{ key: 'b', label: 'B', kind: 'money' }
			],
			1000
		)
	).toEqual([600, 400]);
});

it('fits the longest prefix with an ellipsis without splitting Hindi characters', () => {
	const measure = (s: string) => s.length * 10;
	expect(fitText('abcd', 40, measure)).toBe('abcd');
	expect(fitText('abcd', 30, measure)).toBe('ab…');
	expect(fitText('abcd', 9, measure)).toBe('');
	expect(fitText('सीमा', 20, measure)).toBe('…');
});
