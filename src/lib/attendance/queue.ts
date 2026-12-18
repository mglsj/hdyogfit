/**
 * The device's own record of attendance marks that haven't reached the server yet, and
 * of today's rosters, kept in localStorage per signed-in user so they survive reloads
 * and lost signal. Finances, private notes and documents are never stored here.
 */

export type QueuedMark = {
	opId: string;
	date: string;
	batchId: string;
	sessionId: string;
	memberId: string;
	intended: 'present' | 'absent';
	baseVersion: number;
	/** An owner tapped it while the class was shown as closed: a deliberate correction. */
	correction?: boolean;
	queuedAt: number;
	/** Shown if the mark has a problem, and for visitors not yet on the roster. */
	fullName?: string;
	category?: 'junior' | 'senior';
	/** Set once it has been sent: it may already be saved, even without an answer yet. */
	sentAt?: number;
	/** Waits for this earlier mark's answer, then uses the version that answer gives. */
	after?: string;
};

export type MarkOutcome = {
	sessionId: string | null;
	opId: string;
	/** `failed`: nothing was saved; the mark stays queued and is sent again. */
	result: 'applied' | 'unchanged' | 'review' | 'rejected' | 'failed';
	detail: string | null;
	status: 'present' | 'absent' | null;
	version: number;
};

/** The little bit of Storage this module needs (localStorage in the browser). */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const prefix = (userId: string) => `hyf:${userId}:`;
export const queueKey = (userId: string) => `${prefix(userId)}queue`;
export const rosterKey = (userId: string, batchId: string, date: string) =>
	`${prefix(userId)}roster:${batchId}:${date}`;
export const lastSyncKey = (userId: string) => `${prefix(userId)}last-sync`;

function read<T>(store: KeyValueStore, key: string, fallback: T): T {
	try {
		const raw = store.getItem(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
}

export function loadQueue(store: KeyValueStore, userId: string): QueuedMark[] {
	return read<QueuedMark[]>(store, queueKey(userId), []);
}

export function saveQueue(store: KeyValueStore, userId: string, queue: QueuedMark[]) {
	if (queue.length) store.setItem(queueKey(userId), JSON.stringify(queue));
	else store.removeItem(queueKey(userId));
}

/**
 * Adds a mark. A newer mark for the same person and class replaces an older one that
 * hasn't been sent, so tapping on/off while offline sends only the final choice. If the
 * older one was already sent, the server may have saved it, so the new one is kept and
 * waits for that answer before it is sent.
 */
export function enqueue(
	store: KeyValueStore,
	userId: string,
	mark: Omit<QueuedMark, 'opId' | 'queuedAt'>,
	newId: () => string = () => crypto.randomUUID()
): QueuedMark {
	const result = enqueueMark(loadQueue(store, userId), mark, newId);
	saveQueue(store, userId, result.queue);
	return result.queued;
}

export function enqueueMark(
	queue: QueuedMark[],
	mark: Omit<QueuedMark, 'opId' | 'queuedAt'>,
	newId: () => string = () => crypto.randomUUID()
) {
	const earlier = queue.findLast(
		(q) => q.sessionId === mark.sessionId && q.memberId === mark.memberId
	);
	if (earlier?.sentAt) {
		const queued: QueuedMark = {
			...mark,
			opId: newId(),
			queuedAt: Date.now(),
			after: earlier.opId
		};
		return { queue: [...queue, queued], queued };
	}
	const rest = queue.filter((q) => q !== earlier);
	// Undoing a mark that never left the phone: nothing to send at all.
	if (earlier && mark.intended !== earlier.intended) {
		return { queue: rest, queued: { ...earlier, ...mark, queuedAt: Date.now() } };
	}
	const queued: QueuedMark = {
		...mark,
		opId: newId(),
		queuedAt: Date.now(),
		after: earlier?.after,
		baseVersion: earlier?.after ? earlier.baseVersion : mark.baseVersion
	};
	return { queue: [...rest, queued], queued };
}

/** Marks that can be sent now (not waiting on an earlier one's answer). */
export function readyToSend(queue: QueuedMark[]) {
	return queue.filter((q) => !q.after);
}

/** Notes that these marks are on their way to the server. */
export function markSent(
	store: KeyValueStore,
	userId: string,
	opIds: string[],
	current = loadQueue(store, userId)
) {
	const sent = new Set(opIds);
	const now = Date.now();
	const queue = current.map((q) => (sent.has(q.opId) ? { ...q, sentAt: now } : q));
	saveQueue(store, userId, queue);
	return queue;
}

/**
 * Drops every mark the server has answered and releases marks that were waiting on them,
 * based on the version the answer reports. Failed ones stay queued for the next try.
 */
export function settle(
	store: KeyValueStore,
	userId: string,
	outcomes: MarkOutcome[],
	current = loadQueue(store, userId)
): QueuedMark[] {
	const answers = new Map(outcomes.filter((o) => o.result !== 'failed').map((o) => [o.opId, o]));
	if (!answers.size) return current;
	const remaining = current
		.filter((q) => !answers.has(q.opId))
		.map((q) => {
			const answer = q.after ? answers.get(q.after) : undefined;
			return answer ? { ...q, after: undefined, baseVersion: answer.version } : q;
		});
	saveQueue(store, userId, remaining);
	return remaining;
}

export function pendingFor(store: KeyValueStore, userId: string, sessionId: string) {
	return loadQueue(store, userId).filter((q) => q.sessionId === sessionId);
}

/** Removes everything this app stored for the user (on sign-out). */
export function clearUserData(store: KeyValueStore, userId: string) {
	const keys: string[] = [];
	for (let i = 0; i < store.length; i++) {
		const key = store.key(i);
		if (key?.startsWith(prefix(userId))) keys.push(key);
	}
	for (const key of keys) store.removeItem(key);
}

/** Clears stored data for whoever used this device, returning how many marks were unsent. */
export function clearAllUsers(store: KeyValueStore): number {
	let unsent = 0;
	const keys: string[] = [];
	for (let i = 0; i < store.length; i++) {
		const key = store.key(i);
		if (!key?.startsWith('hyf:')) continue;
		keys.push(key);
		if (key.endsWith(':queue')) unsent += read<QueuedMark[]>(store, key, []).length;
	}
	for (const key of keys) store.removeItem(key);
	return unsent;
}

export function readCache<T>(store: KeyValueStore, key: string): T | null {
	return read<T | null>(store, key, null);
}

export function writeCache(store: KeyValueStore, key: string, value: unknown) {
	try {
		store.setItem(key, JSON.stringify(value));
	} catch {
		// Storage full or blocked: the app still works online.
	}
}
