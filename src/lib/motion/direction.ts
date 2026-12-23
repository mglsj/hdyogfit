export type Direction = 'forward' | 'back' | 'next' | 'previous';

/**
 * Which way a new page comes in: deeper or back, or along the bottom bar. `roots` are the bar's
 * pages in order; `delta` is how far a browser Back or Forward went.
 */
export function pageDirection(
	from: string,
	to: string,
	roots: string[],
	delta?: number
): Direction {
	const [here, there] = [roots.indexOf(from), roots.indexOf(to)];
	if (here >= 0 && there >= 0) return there > here ? 'next' : 'previous';
	if (delta) return delta < 0 ? 'back' : 'forward';
	// A link up to a page's parent, or from deep inside to one of the bar's pages.
	return there >= 0 || from.startsWith(`${to}/`) ? 'back' : 'forward';
}
