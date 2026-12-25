/** Attendance pages kept on the phone: `pages-<version>`, and `pages` from older versions. */
export const PAGES = 'pages';
export const isPageCache = (name: string) => name === PAGES || name.startsWith(`${PAGES}-`);

const PAGE_PATH = /^\/attendance(?:\/[\w-]+)?$/;

/** Where a page is kept, or nothing for one that isn't kept: another page, or an earlier day. */
export function keptPath(url: URL) {
	return PAGE_PATH.test(url.pathname) && !url.search ? url.pathname : undefined;
}

/**
 * Whether a page belongs to this version of the app. One from another version names files this
 * phone hasn't got, so it would open without signal as a screen where nothing works.
 */
export function fitsVersion(html: string, files: ReadonlySet<string>) {
	const named = html.match(/_app\/immutable\/[\w./-]+/g);
	return !!named && named.every((file) => files.has(`/${file}`));
}

/** What a page tells the service worker. */
export type PageMessage = { keep: string } | { forget: true };

export async function deletePages() {
	const names = await caches.keys();
	await Promise.all(names.filter(isPageCache).map((name) => caches.delete(name)));
}

/** Asks the service worker to keep a page for opening without signal. */
export async function keepPage(path: string) {
	try {
		const { active } = await navigator.serviceWorker.ready;
		const { port1, port2 } = new MessageChannel();
		const heard = new Promise<boolean>((done) => {
			port1.onmessage = () => done(true);
			setTimeout(() => done(false), 3000);
		});
		active?.postMessage({ keep: path } satisfies PageMessage, [port2]);
		// The worker of an older version doesn't listen. The next one takes over what is kept here.
		// Without signal the app opens at the list, so that is kept with every class.
		if (!(await heard)) {
			const cache = await caches.open(PAGES);
			await cache.add(path);
			if (path !== '/attendance') await cache.add('/attendance');
		}
		port1.close();
	} catch {
		// No service worker or storage here: attendance still works online.
	}
}

/** Removes every page copy, and stops the workers from finishing one for the previous person. */
export function forgetPages() {
	try {
		void globalThis.navigator?.serviceWorker
			?.getRegistration()
			.then((found) => {
				for (const worker of [found?.active, found?.waiting, found?.installing])
					worker?.postMessage({ forget: true } satisfies PageMessage);
			})
			.catch(() => {});
		void deletePages().catch(() => {});
	} catch {
		// Private browsing can block these.
	}
}
