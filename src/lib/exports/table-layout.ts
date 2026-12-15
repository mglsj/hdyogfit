import type { Column } from './table';

export const margin = 60;
export const rowHeight = 44;

/** Leave room for the heading, repeated column labels and a footer. Count totals as a row. */
export function pageLayout(count: number, landscape = false) {
	const width = landscape ? 1754 : 1240;
	const height = landscape ? 1240 : 1754;
	const pages = [];
	let start = 0;
	do {
		const headerTop = start === 0 ? 162 : 104;
		const capacity = Math.floor((height - 96 - headerTop) / rowHeight) - 1;
		const end = Math.min(count, start + capacity);
		pages.push({ headerTop, start, end });
		start = end;
	} while (start < count);
	return { width, height, pages };
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined;

/** Keep whole characters and allow space for the ellipsis itself. */
export function fitText(text: string, width: number, measure: (text: string) => number) {
	if (measure(text) <= width) return text;
	if (measure('…') > width) return '';
	const chars = segmenter
		? Array.from(segmenter.segment(text), (s) => s.segment)
		: Array.from(text);
	let low = 0,
		high = chars.length;
	while (low < high) {
		const mid = Math.ceil((low + high) / 2);
		if (measure(chars.slice(0, mid).join('') + '…') <= width) low = mid;
		else high = mid - 1;
	}
	return chars.slice(0, low).join('') + '…';
}

const PADDING = 20;
/** Free text never gets narrower than this before the whole table shrinks instead. */
const MIN_TEXT = 120;

/** Columns that must print in full: figures, dates and identifiers like receipt numbers. */
const exact = (c: Column) => c.kind !== 'text' || c.keep === true;

/**
 * Column widths for a printed page from each column's widest measured cell. Dates, money,
 * numbers and kept columns always get their full width; free text shares what is left and
 * may be shortened. When even that cannot fit, `scale` shrinks the whole table so nothing
 * that matters is ever cut.
 */
export function fitColumns(columns: Column[], content: number[], available: number) {
	const need = content.map((w) => w + PADDING);
	const weights = columns.map((c) => c.width ?? 14);
	const total = need.reduce((s, w) => s + w, 0);
	if (total <= available) {
		const weightSum = weights.reduce((s, w) => s + w, 0);
		const spare = available - total;
		return { scale: 1, widths: need.map((w, i) => w + (spare * weights[i]) / weightSum) };
	}
	const fixed = columns.reduce((s, c, i) => s + (exact(c) ? need[i] : 0), 0);
	const flexible = columns.map((c, i) => (exact(c) ? 0 : Math.min(need[i], MIN_TEXT)));
	const floor = fixed + flexible.reduce((s, w) => s + w, 0);
	if (floor > available) {
		const scale = available / floor;
		return {
			scale,
			widths: columns.map((c, i) => (exact(c) ? need[i] : flexible[i]) * scale)
		};
	}
	// Share the room left after the exact columns among the text columns, by weight.
	const room = available - fixed;
	const textWeight = columns.reduce((s, c, i) => s + (exact(c) ? 0 : weights[i]), 0);
	return {
		scale: 1,
		widths: columns.map((c, i) => (exact(c) ? need[i] : (room * weights[i]) / textWeight))
	};
}
