import { expect, it, vi } from 'vitest';
import { restoreScroll } from './scroll';
import { settled } from 'svelte';

it('cancels a pending restoration when the user leaves', async () => {
	const scrollTo = vi.fn();
	vi.stubGlobal('scrollTo', scrollTo);
	try {
		const main = { querySelector: () => null } as unknown as HTMLElement;
		const { cancel, done } = restoreScroll(main, 600);
		cancel();
		await done;
		await settled();
		expect(scrollTo).not.toHaveBeenCalled();
	} finally {
		vi.unstubAllGlobals();
	}
});

it('waits for real rows even when placeholders are tall enough, then disconnects', async () => {
	let pending = true;
	let changed!: () => void;
	const disconnect = vi.fn();
	const scrollTo = vi.fn();
	vi.stubGlobal('scrollTo', scrollTo);
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(callback: () => void) {
				changed = callback;
			}
			observe() {}
			disconnect = disconnect;
		}
	);
	try {
		const main = { querySelector: () => (pending ? {} : null) } as unknown as HTMLElement;
		const { done } = restoreScroll(main, 900);
		changed();
		expect(scrollTo).not.toHaveBeenCalled();
		pending = false;
		changed();
		await done;
		expect(scrollTo).toHaveBeenCalledWith(0, 900);
		expect(disconnect).toHaveBeenCalledOnce();
	} finally {
		vi.unstubAllGlobals();
	}
});
