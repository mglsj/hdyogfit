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
				if (event.key === null || event.key === queueKey(userId))
					this.queue = loadQueue(localStorage, userId);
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

	mark(mark: Omit<QueuedMark, 'opId' | 'queuedAt'>) {
		const { queue } = enqueueMark(this.queue, mark);
		saveQueue(localStorage, this.userId, queue);
		this.queue = queue;
		clearTimeout(this.#pause);
		this.#pause = setTimeout(() => void this.flush(), 500);
	}

	async flush() {
		clearTimeout(this.#pause);
		this.#pause = undefined;
		if (!this.online || this.sending || !this.queue.length) return;
		this.sending = true;
		try {
			// Answers release marks that waited on them, so keep going until nothing is ready.
			for (let ready = readyToSend(this.queue); ready.length; ready = readyToSend(this.queue)) {
				const date = ready[0].date;
				const marks = ready.filter((q) => q.date === date).slice(0, CHUNK);
				this.queue = markSent(
					localStorage,
					this.userId,
					marks.map((q) => q.opId),
					this.queue
				);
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
				// This chunk may include classes that are no longer on screen.
				const keys = new Set(marks.map((q) => rosterKey(this.userId, q.batchId, date)));
				for (const key of keys) {
					const copy = readCache<Roster>(localStorage, key);
					if (!copy) continue;
					const { entries } = applyOutcomes(copy.session.id, copy.entries, marks, outcomes);
					writeCache(localStorage, key, { ...copy, entries });
				}
				for (const listener of [...this.#listeners]) listener(marks, outcomes);
				const names = new Map(marks.map((q) => [q.opId, q.fullName]));
				this.queue = settle(localStorage, this.userId, outcomes, this.queue);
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
