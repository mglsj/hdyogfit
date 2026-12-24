import { phoneStore, removeCopies } from './queue';

const active = 'hyf:active-user';

/** Tells the other tabs too when the browser blocks storage, and with it storage events. */
const openChannel = () =>
	'BroadcastChannel' in globalThis ? new BroadcastChannel(active) : undefined;

function forgetCopies(keep?: string) {
	removeCopies(phoneStore, (key) => {
		const match = /^hyf:([^:]+):(?:roster:|last-sync$|queue:ack$)/.exec(key);
		return !!match && match[1] !== keep;
	});
	try {
		void globalThis.caches?.delete('pages').catch(() => {});
	} catch {
		// Private browsing can block the cache too.
	}
}

export function clearDevice() {
	forgetCopies();
	try {
		phoneStore.removeItem(active);
	} catch {
		// The other tabs are told below.
	}
	const channel = openChannel();
	channel?.postMessage(null);
	channel?.close();
}

export function canReadCopy(userId: string) {
	try {
		const owner = phoneStore.getItem(active);
		return !owner || owner === userId;
	} catch {
		return false;
	}
}

export function activateUser(userId: string, stop: () => void) {
	const events = new AbortController();
	const dispose = () => events.abort();
	// An offline page can still have the previous person's id.
	if (navigator.onLine === false && !canReadCopy(userId)) {
		stop();
		addEventListener('online', () => location.reload(), { once: true, signal: events.signal });
		return dispose;
	}
	try {
		if (phoneStore.getItem(active) !== userId) {
			forgetCopies(userId);
			phoneStore.setItem(active, userId);
		}
	} catch {
		// Online attendance still works without storage.
	}
	const changed = (user: string | null) => {
		if (user === userId || events.signal.aborted) return;
		events.abort();
		stop();
		location.reload();
	};
	addEventListener(
		'storage',
		(event) => {
			if (event.key === active) changed(event.newValue);
		},
		{ signal: events.signal }
	);
	const channel = openChannel();
	if (channel) {
		channel.onmessage = ({ data }: MessageEvent<string | null>) => changed(data);
		events.signal.addEventListener('abort', () => channel.close());
		channel.postMessage(userId);
	}
	return dispose;
}
