import {
	enqueue,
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
import { syncMarks } from './attendance.remote';

const RETRY_MS = 30_000;
/** Well under what the server accepts in one request. */
const CHUNK = 100;

/**
 * Sends this device's queued attendance marks: straight away when online, again when the
 * connection comes back, and every 30 seconds while anything is waiting.
 */
class AttendanceSync {
	queue = $state<QueuedMark[]>([]);
	lastSync = $state<number | null>(null);
	online = $state(true);
	sending = $state(false);
	/** Marks the server didn't apply, for showing to the person who made them. */
	problems = $state<(MarkOutcome & { fullName?: string })[]>([]);
	#listeners = new Set<(outcomes: MarkOutcome[]) => void>();
	#timer: ReturnType<typeof setInterval> | undefined;

	constructor(readonly userId: string) {
		this.queue = loadQueue(localStorage, userId);
		this.lastSync = readCache<number>(localStorage, lastSyncKey(userId));
		this.online = navigator.onLine;
		addEventListener('online', () => {
			this.online = true;
			void this.flush();
		});
		addEventListener('offline', () => (this.online = false));
		this.#timer = setInterval(() => {
			if (this.queue.length) void this.flush();
		}, RETRY_MS);
	}

	/** Called with every batch of answers, so screens can refresh. */
	onSynced(listener: (outcomes: MarkOutcome[]) => void) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	mark(mark: Omit<QueuedMark, 'opId' | 'queuedAt'>) {
		enqueue(localStorage, this.userId, mark);
		this.queue = loadQueue(localStorage, this.userId);
		void this.flush();
	}

	async flush() {
		if (this.sending || !readyToSend(this.queue).length) return;
		this.sending = true;
		try {
			const all: MarkOutcome[] = [];
			// Answers release marks that waited on them, so keep going until nothing is ready.
			for (let ready = readyToSend(this.queue); ready.length; ready = readyToSend(this.queue)) {
				const date = ready[0].date;
				const marks = ready.filter((q) => q.date === date).slice(0, CHUNK);
				this.queue = markSent(
					localStorage,
					this.userId,
					marks.map((q) => q.opId)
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
				const names = new Map(marks.map((q) => [q.opId, q.fullName]));
				this.queue = settle(localStorage, this.userId, outcomes);
				this.problems.push(
					...outcomes
						.filter((o) => o.result === 'review' || o.result === 'rejected')
						.map((o) => ({ ...o, fullName: names.get(o.opId) }))
				);
				all.push(...outcomes);
				// Something failed on the server: stop here and try again later.
				if (outcomes.some((o) => o.result === 'failed')) break;
			}
			this.lastSync = Date.now();
			writeCache(localStorage, lastSyncKey(this.userId), this.lastSync);
			this.online = true;
			for (const listener of this.#listeners) listener(all);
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
