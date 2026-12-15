import { describe, expect, it } from 'vitest';
import { paginateRows } from './layout';

describe('document pagination', () => {
	it('keeps an empty document on one page', () => {
		expect(paginateRows([], 100, 40)).toEqual([[]]);
	});

	it('accepts an exact fit including the summary', () => {
		expect(paginateRows([20, 50], 100, 30)).toEqual([[0, 1]]);
	});

	it('moves the last row with the summary when one pixel short', () => {
		expect(paginateRows([20, 50], 100, 31)).toEqual([[0], [1]]);
	});

	it('uses the full height on earlier pages and respects variable row heights', () => {
		expect(paginateRows([60, 40, 80, 30, 20], 100, 50)).toEqual([[0, 1], [2], [3, 4]]);
	});

	it('allows a summary-only page when the last row cannot share it', () => {
		expect(paginateRows([10, 90], 100, 30)).toEqual([[0, 1], []]);
	});

	it('prints every bill in a month exactly once and in order', () => {
		const pages = paginateRows(Array<number>(31).fill(74), 1110, 200);
		expect(pages.map((page) => page.length)).toEqual([15, 15, 1]);
		expect(pages.flat()).toEqual(Array.from({ length: 31 }, (_, i) => i));
	});
});
