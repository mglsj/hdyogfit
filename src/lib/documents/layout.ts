/** Pack row indices in order, keeping the final row with the summary when possible. */
export function paginateRows(heights: number[], capacity: number, summary: number): number[][] {
	let page: number[] = [];
	const pages = [page];
	let remaining = capacity;

	for (const [index, height] of heights.entries()) {
		const last = index === heights.length - 1;
		const reserve = last && height + summary <= capacity ? summary : 0;
		if (height + reserve > remaining && page.length) {
			page = [];
			pages.push(page);
			remaining = capacity;
		}
		page.push(index);
		remaining -= height;
	}
	if (summary > remaining) pages.push([]);
	return pages;
}
