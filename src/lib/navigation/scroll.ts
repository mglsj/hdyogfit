import { settled } from 'svelte';

/** Kit can commit a pending boundary before the rows exist. Wait for its
 * placeholder to leave, then let Svelte finish the DOM update before scrolling.
 * `done` also resolves when cancelled, so nobody waits for a page that was left. */
export function restoreScroll(main: HTMLElement, y: number) {
	let cancelled = false;
	let observer: MutationObserver | undefined;
	let finish!: () => void;
	const done = new Promise<void>((resolve) => (finish = resolve));
	const restore = async () => {
		await settled();
		if (!cancelled) scrollTo(0, y);
		finish();
	};
	const pending = () => main.querySelector('[data-page-pending]');
	if (pending()) {
		observer = new MutationObserver(() => {
			if (pending()) return;
			observer?.disconnect();
			void restore();
		});
		observer.observe(main, { childList: true, subtree: true });
	} else {
		void restore();
	}
	return {
		done,
		cancel: () => {
			cancelled = true;
			observer?.disconnect();
			finish();
		}
	};
}
