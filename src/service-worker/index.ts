// Caches the built app and static files so the installed app opens quickly, even offline.
// Of the pages, only the attendance screens are kept, for taking attendance without signal;
// they are rendered without member data (the roster is fetched and kept by the page itself).
// All other pages and data are never cached: they contain personal records and must stay fresh.
import { self } from '$app/service-worker';
import { version } from '$app/env';
import { immutable, assets } from '$app/manifest';
import { resolve } from '$app/paths';
import {
	deletePages,
	fitsVersion,
	isPageCache,
	keptPath,
	PAGES,
	type PageMessage
} from '#lib/attendance/pages.ts';
import { noInternetPage } from './no-internet';

const CACHE = `shell-${version}`;
/** Pages and the files they name go together, so each version of the app has its own copies. */
const KEPT = `${PAGES}-${version}`;
/** Pages the server already sends for a newer version, waiting until this phone gets it. */
const NEXT = `${PAGES}-next`;
const BUILT = new Set(immutable.map((a) => resolve(a.path)));
// Google's font is only for the sign-in button, which needs a connection anyway.
const ASSETS = [...immutable, ...assets]
	.filter((a) => !a.path.includes('google-sans'))
	.map((a) => resolve(a.path));

/** Goes up when the phone changes hands: a page asked for before that is never kept after it. */
let hands = 0;

/** Keeps a good answer; a sign-in page or a refusal never replaces the last good copy. */
async function keep(path: string, response: Response, asked: number) {
	if (!response.ok || response.redirected) return;
	if (!response.headers.get('content-type')?.includes('text/html')) return;
	const fits = fitsVersion(await response.clone().text(), BUILT);
	const cache = await caches.open(fits ? KEPT : NEXT);
	if (asked !== hands) return;
	await cache.put(path, response);
	if (asked !== hands) await deletePages();
	// The app was updated: get the new version ready for the next time it is opened.
	if (!fits) await self.registration.update().catch(() => {});
}

const copyOf = async (path: string) =>
	(await caches.open(KEPT)).match(path, { ignoreSearch: true, ignoreVary: true });

/**
 * Takes over the pages another version kept: as they are when they already fit this one,
 * otherwise fetched again. No connection means no new version yet, so the old one keeps working.
 */
async function takeOver(fetchAgain: boolean) {
	const asked = hands;
	for (const name of (await caches.keys()).filter((n) => isPageCache(n) && n !== KEPT)) {
		const cache = await caches.open(name);
		for (const request of await cache.keys()) {
			const path = keptPath(new URL(request.url));
			if (!path || (await copyOf(path))) continue;
			const copy = await cache.match(request, { ignoreVary: true });
			if (copy && fitsVersion(await copy.clone().text(), BUILT)) await keep(path, copy, asked);
			else if (fetchAgain) {
				const response = await fetch(path);
				if (response.status >= 500 || [408, 425, 429].includes(response.status))
					throw new Error('The new version waits for the server.');
				await keep(path, response, asked);
			}
		}
	}
}

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(ASSETS))
			.then(() => takeOver(true))
	);
});

self.addEventListener('activate', (event) => {
	// Look after open pages straight away, so the first visit already works offline.
	event.waitUntil(
		self.clients
			.claim()
			.then(() => takeOver(false))
			.then(() => caches.keys())
			.then((keys) =>
				Promise.all(keys.filter((k) => k !== CACHE && k !== KEPT).map((k) => caches.delete(k)))
			)
	);
});

async function keepAsked(path: string) {
	const asked = hands;
	await keep(path, await fetch(path), asked);
	// Without signal the app opens at the list, so it must be as new as the class.
	const list = '/attendance';
	if (path !== list) await keep(list, await fetch(list), asked);
}

// Opening a class from the list is an in-app navigation this worker never sees, so the page asks.
self.addEventListener('message', (event) => {
	const message = event.data as PageMessage;
	if ('forget' in message) {
		hands++;
		event.waitUntil(deletePages());
		return;
	}
	event.ports[0]?.postMessage('heard');
	const path = keptPath(new URL(message.keep, self.location.origin));
	if (path) event.waitUntil(keepAsked(path).catch(() => {}));
});

/** Network first. Without a connection: the kept attendance page, or one that says so. */
async function openPage(event: FetchEvent, url: URL) {
	const asked = hands;
	try {
		const response = await fetch(event.request);
		const path = keptPath(url);
		if (path) event.waitUntil(keep(path, response.clone(), asked).catch(() => {}));
		return response;
	} catch {
		const copy = url.pathname.startsWith('/attendance') && (await copyOf(url.pathname));
		if (copy) return copy;
		const attendance = !!(await copyOf('/attendance'));
		// The installed app opens here: attendance is the one thing that works without signal.
		if (url.pathname === '/' && attendance)
			return Response.redirect(new URL('/attendance', url).href, 302);
		return noInternetPage(attendance);
	}
}

self.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;
	const url = new URL(event.request.url);
	if (url.origin !== self.location.origin) return;
	if (event.request.mode === 'navigate') {
		if (!url.pathname.startsWith('/api/')) event.respondWith(openPage(event, url));
		return;
	}
	if (!ASSETS.includes(url.pathname)) return;
	event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(event.request)));
});
