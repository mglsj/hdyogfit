/**
 * The pages this tab has visited inside the app, in browser-history order, so the top Back
 * button can return to the page someone actually came from. A form page left by saving it
 * is skipped: Back after "Save" goes to the page before the form, not the form again.
 */

export type TrailEntry = {
	/** The browser history entry's own id (unique, not a position). */
	id: number;
	url: string;
	/** Left by submitting a form on it: don't go back to it. */
	submitted?: boolean;
};

/** `at` is the position in `entries` of the page on screen. */
export type Trail = { at: number; entries: TrailEntry[] };

export const emptyTrail = (): Trail => ({ at: -1, entries: [] });

/**
 * Records arriving at the history entry `id` showing `url`. `traverse` is a step back or
 * forward (or a reload): the entry is looked up. Otherwise it is a new page after the
 * current one, which forgets the old forward pages as the browser does, even when its
 * number was used before (SvelteKit numbers a new page as the current one + 1), or the
 * current page replaced in place (same number). `leftBySubmit` marks the page just left as
 * a submitted form.
 */
export function arrive(
	trail: Trail,
	id: number,
	url: string,
	{ leftBySubmit, traverse = true }: { leftBySubmit: boolean; traverse?: boolean }
): Trail {
	const entries = trail.entries.map((entry, i) =>
		leftBySubmit && i === trail.at && entry.id !== id ? { ...entry, submitted: true } : entry
	);
	const current = entries[trail.at];
	if (traverse) {
		const known = entries.findIndex((entry) => entry.id === id);
		if (known >= 0) {
			entries[known] = { ...entries[known], url };
			return { at: known, entries };
		}
	} else if (current?.id === id) {
		// The same entry with a new address (filters changed in place).
		entries[trail.at] = { ...current, url };
		return { at: trail.at, entries };
	}
	const kept = entries.slice(0, trail.at + 1);
	return { at: kept.length, entries: [...kept, { id, url }] };
}

const pathOf = (url: string) => new URL(url, 'http://x').pathname;

/** How many history steps back the Back button goes, or null when there's no earlier page. */
export function backSteps(trail: Trail): number | null {
	const here = trail.entries[trail.at];
	if (!here) return null;
	for (let i = trail.at - 1; i >= 0; i--) {
		const entry = trail.entries[i];
		if (entry.submitted) continue;
		// The same page with other filters: not somewhere else to go back to.
		if (pathOf(entry.url) === pathOf(here.url)) continue;
		return trail.at - i;
	}
	return null;
}
