import { getContext, setContext, type Snippet } from 'svelte';

const KEY = Symbol('page-header-extra');

/** Lets the app layout put something (the notification bell) in every page's header. */
export function setHeaderExtra(extra: () => Snippet | undefined) {
	setContext(KEY, extra);
}

export function headerExtra(): Snippet | undefined {
	return getContext<(() => Snippet | undefined) | undefined>(KEY)?.();
}
