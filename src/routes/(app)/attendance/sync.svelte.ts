import {
	enqueueMark,
	saveQueue,
	rosterKey,
	queueKey,
	lastSyncKey,
	loadQueue,
	markSent,
	readCache,
	readyToSend,
	settle,
	writeCache,
	type MarkOutcome,
	type QueuedMark
} from '#lib/attendance/queue.ts';
import { applyOutcomes, type Roster } from '#lib/attendance/roster.ts';
import { syncMarks } from './attendance.remote';

type Acknowledgement = { marks: QueuedMark[]; outcomes: MarkOutcome[] };
const acknowledgementKey = (userId: string) => queueKey(userId) + ':ack';
const RETRY_MS = 30_000;
/** Well under what the server accepts in one request. */
const CHUNK = 100;

/**
 * Sends this device's queued attendance marks: after a short pause, again when the
 * connection comes back, and every 30 seconds while anything is waiting.
 */
class AttendanceSync {
	queue = $state.raw<QueuedMark[]>([]);
	lastSync = $state<number | null>(null);
	online = $state(true);
	sending = $state(false);
	/** Marks the server didn't apply, for showing to the person who made them. */
	problems = $state<(MarkOutcome & { fullName?: string })[]>([]);
	#listeners = new Set<(marks: QueuedMark[], outcomes: MarkOutcome[]) => void>();
	#pendingWrites = 0;
	#pause: ReturnType<typeof setTimeout> | undefined;
	#events = new AbortController();
	#timer: ReturnType<typeof setInterval> | undefined;

	constructor(readonly userId: string) {
		this.queue = loadQueue(localStorage, userId);
		this.lastSync = readCache<number>(localStorage, lastSyncKey(userId));
		this.online = navigator.onLine;
		const { signal } = this.#events;
		addEventListener(
			'storage',
			(event) => {
				if (event.key === acknowledgementKey(userId) && event.newValue) {
					const { marks, outcomes } = JSON.parse(event.newValue) as Acknowledgement;
					this.#notify(marks, outcomes);
				} else if (event.key === null || event.key === queueKey(userId)) {
					// A delayed "sent" event must not read ahead past an acknowledgement.
					if (
						!this.#pendingWrites &&
						(event.key === null || event.newValue === localStorage.getItem(event.key))
					)
						this.queue = loadQueue(localStorage, userId);
				}
			},
			{ signal }
		);
		addEventListener(
			'online',
			() => {
				this.online = true;
				void this.flush();
			},
			{ signal }
		);
		addEventListener('offline', () => (this.online = false), { signal });
		this.#timer = setInterval(() => {
			if (!this.#pause && this.queue.length) void this.flush();
		}, RETRY_MS);
	}

	/** Called with every batch of answers, so screens can refresh. */
	onSynced(listener: (marks: QueuedMark[], outcomes: MarkOutcome[]) => void) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#notify(marks: QueuedMark[], outcomes: MarkOutcome[]) {
		for (const listener of [...this.#listeners]) listener(marks, outcomes);
	}

	// Storage notifications can lag writes. Keep the lock only for the
	// read/modify/write, never while waiting for the network.
	#mutate(change: (queue: QueuedMark[]) => QueuedMark[]) {
		const run = () => {
			if (this.#events.signal.aborted) return;
			const queue = change(loadQueue(localStorage, this.userId));
			if (!this.#pendingWrites) this.queue = queue;
		};
		return navigator.locks ? navigator.locks.request(queueKey(this.userId), run) : run();
	}

	mark(mark: Omit<QueuedMark, 'opId' | 'queuedAt'>) {
		clearTimeout(this.#pause);
		this.#pause = setTimeout(() => void this.flush(), 500);
		// Show taps synchronously, including rapid undo while waiting for the lock.
		const opId = crypto.randomUUID();
		const apply = (queue: QueuedMark[]) => enqueueMark(queue, mark, () => opId).queue;
		this.queue = apply(this.queue);
		this.#pendingWrites++;
		void this.#mutate((current) => {
			this.#pendingWrites--;
			const queue = apply(current);
			saveQueue(localStorage, this.userId, queue);
			return queue;
		});
	}

	async flush() {
		clearTimeout(this.#pause);
		this.#pause = undefined;
		if (!this.online || this.sending || (!this.queue.length && !this.#pendingWrites)) return;
		this.sending = true;
		try {
			// Answers release marks that waited on them, so keep going until nothing is ready.
			while (true) {
				let marks: QueuedMark[] = [];
				await this.#mutate((current) => {
					const ready = readyToSend(current);
					if (!ready.length) return current;
					marks = ready.filter((q) => q.date === ready[0].date).slice(0, CHUNK);
					return markSent(
						localStorage,
						this.userId,
						marks.map((q) => q.opId),
						current
					);
				});
				if (!marks.length) break;
				const date = marks[0].date;
				const outcomes = await syncMarks({
					date,
					ops: marks.map(({ opId, sessionId, memberId, intended, baseVersion, correction }) => ({
						opId,
						sessionId,
						memberId,
						intended,
						baseVersion,
						correction
					}))
				});
				if (this.#events.signal.aborted) return;
				await this.#mutate((current) => {
					// This chunk may include classes that are no longer on screen.
					const keys = new Set(marks.map((q) => rosterKey(this.userId, q.batchId, date)));
					for (const key of keys) {
						const copy = readCache<Roster>(localStorage, key);
						if (!copy) continue;
						const { entries } = applyOutcomes(copy.session.id, copy.entries, marks, outcomes);
						writeCache(localStorage, key, { ...copy, entries });
					}
					this.#notify(marks, outcomes);
					// Use the same storage event stream as the queue so peers see the
					// answers before settlement. No acknowledgement history is retained.
					const key = acknowledgementKey(this.userId);
					writeCache(localStorage, key, { marks, outcomes });
					localStorage.removeItem(key);
					return settle(localStorage, this.userId, outcomes, current);
				});
				const names = new Map(marks.map((q) => [q.opId, q.fullName]));
				this.problems.push(
					...outcomes
						.filter((o) => o.result === 'review' || o.result === 'rejected')
						.map((o) => ({ ...o, fullName: names.get(o.opId) }))
				);
				if (this.#pause) break;
				// Something failed on the server: stop here and try again later.
				if (outcomes.some((o) => o.result === 'failed')) break;
			}
			this.lastSync = Date.now();
			writeCache(localStorage, lastSyncKey(this.userId), this.lastSync);
			this.online = navigator.onLine;
		} catch {
			// No signal or the server is unreachable: everything stays queued for the next try.
			this.online = navigator.onLine;
		} finally {
			this.sending = false;
		}
	}

	dismissProblems() {
		this.problems = [];
	}

	stop() {
		this.#events.abort();
		clearTimeout(this.#pause);
		clearInterval(this.#timer);
	}
}

let current: AttendanceSync | undefined;

/** The one sync for whoever is signed in on this device. */
export function attendanceSync(userId: string) {
	if (current?.userId !== userId) {
		current?.stop();
		current = new AttendanceSync(userId);
	}
	return current;
}
