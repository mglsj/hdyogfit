import { restoreScroll } from './scroll';
import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
import { arrive, backSteps, emptyTrail, type Trail } from './trail';

const TRAIL_KEY = 'hyf:trail';
const SCROLL_KEY = 'hyf:scroll';
/** Where SvelteKit keeps each history entry's own id. */
const METADATA = 'sveltekit:metadata';

function readJson<T>(key: string, fallback: T): T {
	try {
		const raw = sessionStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
}

function writeJson(key: string, value: unknown) {
	try {
		sessionStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Storage blocked: Back falls back to each page's parent.
	}
}

/** The id SvelteKit gives the current history entry: unique, but not a position. */
const historyId = () => {
	const metadata = (history.state as Record<string, { historyIndex?: unknown }> | null)?.[METADATA];
	return typeof metadata?.historyIndex === 'number' ? metadata.historyIndex : null;
};

const here = () => location.pathname + location.search;

/** The scroll position being put back on the page just opened, if any. */
let restoring: ReturnType<typeof restoreScroll> | null = null;

/**
 * Waits for the page just opened to be scrolled where it was left, but no longer than `ms`: a
 * slow list shows its placeholders meanwhile, and `onLate` runs once its rows are in place.
 */
export async function scrollRestored(ms: number, onLate: () => void): Promise<void> {
	const current = restoring;
	if (!current) return;
	let late = false;
	await Promise.race([
		current.done,
		new Promise<void>((resolve) =>
			setTimeout(() => {
				late = true;
				resolve();
			}, ms)
		)
	]);
	if (!late) return;
	void current.done.then(() => {
		// Someone may have left the page while it loaded.
		if (restoring === current) onLate();
	});
}

let tracker: { back(fallback: string): void } | null = null;

/** Back to the page someone came from, else to `fallback` (the page's parent). */
export function goBack(fallback: string) {
	if (tracker) tracker.back(fallback);
	else void goto(fallback);
}

/**
 * Keeps the Back trail and each main page's scroll position for this tab. Call once,
 * from the app layout. `roots` are the bottom-bar pages, which come back where they were
 * left even when opened from the bar rather than with Back.
 */
export function trackNavigation(roots: () => string[]) {
	const stored = readJson<Trail | null>(TRAIL_KEY, null);
	let trail: Trail = stored && Array.isArray(stored.entries) ? stored : emptyTrail();
	let submittedOn: string | null = null;
	const scrolls: Record<string, number> = readJson(SCROLL_KEY, {});

	$effect(() => {
		const onSubmit = () => (submittedOn = here());
		document.addEventListener('submit', onSubmit, true);
		return () => {
			restoring?.cancel();
			document.removeEventListener('submit', onSubmit, true);
		};
	});

	beforeNavigate(({ from }) => {
		restoring?.cancel();
		restoring = null;
		if (!from) return;
		scrolls[from.url.pathname + from.url.search] = scrollY;
		writeJson(SCROLL_KEY, scrolls);
	});

	afterNavigate(({ from, to, type }) => {
		const id = historyId();
		if (id === null || !to) return;
		const leftBySubmit = !!from && submittedOn === from.url.pathname + from.url.search;
		submittedOn = null;
		// Back/forward and a fresh load look the entry up; anything else is a new page (or the
		// same entry replaced), whatever number it got.
		const traverse = type === 'popstate' || type === 'enter';
		trail = arrive(trail, id, to.url.pathname + to.url.search, { leftBySubmit, traverse });
		writeJson(TRAIL_KEY, trail);

		// Back (or a main page opened from the bar) comes back where it was left. Lists load
		// after the page opens, so the browser's own restore can land too early.
		if (type === 'popstate' || (type === 'link' && roots().includes(to.url.pathname))) {
			const y = scrolls[to.url.pathname + to.url.search];
			const main = document.getElementById('main');
			if (y && main) restoring = restoreScroll(main, y);
		}
	});

	tracker = {
		back(fallback: string) {
			const steps = backSteps(trail);
			if (steps) history.go(-steps);
			else void goto(fallback);
		}
	};
}
