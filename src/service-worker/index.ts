// Caches the built app and static files so the installed app opens quickly, even offline.
// Of the pages, only the attendance screens are kept, for taking attendance without signal;
// they are rendered without member data (the roster is fetched and kept by the page itself).
// All other pages and data are never cached: they contain personal records and must stay fresh.
import { self } from '$app/service-worker';
import { version } from '$app/env';
import { immutable, assets } from '$app/manifest';
import { resolve } from '$app/paths';

const CACHE = `shell-${version}`;
const PAGES = 'pages';
// Google's font is only for the sign-in button, which needs a connection anyway.
const ASSETS = [...immutable, ...assets]
	.filter((a) => !a.path.includes('google-sans'))
	.map((a) => resolve(a.path));

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
	// Look after open pages straight away, so the first visit already works offline.
	event.waitUntil(
		self.clients
			.claim()
			.then(() =>
				caches
					.keys()
					.then((keys) =>
						Promise.all(keys.filter((k) => k !== CACHE && k !== PAGES).map((k) => caches.delete(k)))
					)
			)
	);
});

const isAttendancePage = (url: URL) =>
	url.pathname === '/attendance' || url.pathname.startsWith('/attendance/');

/** Network first; the last good copy only when there is no connection. */
async function attendancePage(request: Request) {
	const cache = await caches.open(PAGES);
	try {
		const response = await fetch(request);
		if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
			await cache.put(request, response.clone());
		}
		return response;
	} catch (error) {
		// The copy may have been stored by the page itself, with different request headers.
		const copy = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
		if (copy) return copy;
		throw error;
	}
}

self.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;
	const url = new URL(event.request.url);
	if (url.origin !== self.location.origin) return;
	if (event.request.mode === 'navigate' && isAttendancePage(url)) {
		event.respondWith(attendancePage(event.request));
		return;
	}
	if (!ASSETS.includes(url.pathname)) return;
	event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(event.request)));
});
