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

export function columnWidths(columns: Column[], available: number) {
	const weights = columns.map((c) => c.width ?? 14);
	const total = weights.reduce((sum, w) => sum + w, 0);
	return weights.map((w) => (available * w) / total);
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
