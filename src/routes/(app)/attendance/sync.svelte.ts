import {
	enqueueMark,
	saveQueue,
	rosterKey,
	queueKey,
	lastSyncKey,
	loadQueue,
	phoneStore,
	removeCopies,
	withSent,
	readCache,
	readyToSend,
	settled,
	writeCache,
	type MarkOutcome,
	type QueuedMark
} from '#lib/attendance/queue.ts';
import { applyOutcomes, type Roster } from '#lib/attendance/roster.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { closeClass, syncMarks } from './attendance.remote';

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
	storageFailed = $state(false);
	// Only overlay changes that didn't reach storage. A missing saved tick may be a peer's undo.
	#changes = new Map<string, QueuedMark | null>();
	#last: QueuedMark[] = [];
	/** Marks the server didn't apply, for showing to the person who made them. */
	problems = $state<(MarkOutcome & { fullName?: string })[]>([]);
	#listeners = new Set<(marks: QueuedMark[], outcomes: MarkOutcome[]) => void>();
	#pendingWrites = 0;
	#recent = new Set<string>();
	#pause: ReturnType<typeof setTimeout> | undefined;
	#events = new AbortController();
	#timer: ReturnType<typeof setInterval> | undefined;

	constructor(readonly userId: string) {
		const cutoff = studioToday(new Date(Date.now() - 7 * 86_400_000));
		removeCopies(phoneStore, (key) => /^hyf:[^:]+:roster:/.test(key) && key.slice(-10) < cutoff);
		this.queue = this.#last = loadQueue(phoneStore, userId);
		this.lastSync = readCache<number>(phoneStore, lastSyncKey(userId));
		this.online = navigator.onLine;
		const { signal } = this.#events;
		addEventListener(
			'storage',
			(event) => {
				if (event.key === acknowledgementKey(userId) && event.newValue) {
					const { marks, outcomes } = JSON.parse(event.newValue) as Acknowledgement;
					this.#notify(marks, outcomes);
					// The answer can arrive even if the other tab couldn't save the shorter queue.
					const before = this.#merged();
					const next = settled(before, outcomes);
					this.#remember(before, next);
					if (!this.#pendingWrites) this.queue = next;
				} else if (event.key === null || event.key === queueKey(userId)) {
					// The other tab could save after all, so what it stored counts again.
					if (!this.storageFailed) this.#changes.clear();
					// A delayed "sent" event must not read ahead past an acknowledgement.
					if (this.#pendingWrites) return;
					try {
						if (event.key && event.newValue !== phoneStore.getItem(event.key)) return;
					} catch {
						return;
					}
					this.queue = this.#last = this.#merged();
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

	#merged() {
		const stored = loadQueue(phoneStore, this.userId, this.#last);
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- used once, never shown
		const byId = new Map(stored.map((q) => [q.opId, q]));
		for (const [id, mark] of this.#changes) {
			if (mark) byId.set(id, mark);
			else byId.delete(id);
		}
		return [...byId.values()];
	}

	#remember(before: QueuedMark[], next: QueuedMark[]) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- used once, never shown
		const previous = new Map(before.map((q) => [q.opId, q]));
		for (const mark of next) {
			if (previous.get(mark.opId) !== mark) this.#changes.set(mark.opId, mark);
			previous.delete(mark.opId);
		}
		for (const id of previous.keys()) this.#changes.set(id, null);
		this.#last = next;
	}

	#save(queue: QueuedMark[], retry = true): boolean {
		try {
			saveQueue(phoneStore, this.userId, queue);
			return true;
		} catch {
			if (!retry) return false;
			const needed = new Set(queue.map((q) => rosterKey(this.userId, q.batchId, q.date)));
			removeCopies(phoneStore, (key) => /^hyf:[^:]+:roster:/.test(key) && !needed.has(key));
			return this.#save(queue, false);
		}
	}

	// Storage notifications can lag writes. Keep the lock only for the
	// read/modify/write, never while waiting for the network.
	async #mutate(change: (queue: QueuedMark[]) => QueuedMark[]) {
		let started = false;
		const run = () => {
			started = true;
			if (this.#events.signal.aborted) return;
			const before = this.#merged();
			const queue = change(before);
			if (queue !== before || this.#changes.size) {
				this.storageFailed = !this.#save(queue);
				if (this.storageFailed) this.#remember(before, queue);
				else this.#changes.clear();
			}
			this.#last = queue;
			if (!this.#pendingWrites) this.queue = queue;
		};
		try {
			if (navigator.locks) return await navigator.locks.request(queueKey(this.userId), run);
		} catch (error) {
			// A lock request can be denied when storage is disabled.
			if (started) throw error;
		}
		run();
	}

	mark(mark: Omit<QueuedMark, 'opId' | 'queuedAt'>) {
		if (this.#events.signal.aborted) return;
		clearTimeout(this.#pause);
		this.#pause = setTimeout(() => void this.flush(), 500);
		// Show taps synchronously, including rapid undo while waiting for the lock.
		const opId = crypto.randomUUID();
		this.#recent.add(opId);
		const apply = (queue: QueuedMark[]) => enqueueMark(queue, mark, () => opId).queue;
		this.queue = apply(this.queue);
		this.#pendingWrites++;
		void this.#mutate((current) => {
			this.#pendingWrites--;
			return apply(current);
		});
	}

	#checkAccount(error: unknown) {
		if ((error as { status?: number })?.status === 409 && !this.#events.signal.aborted) {
			this.stop();
			location.reload();
		}
	}

	async finish(sessionId: string) {
		this.#events.signal.throwIfAborted();
		try {
			await closeClass({ sessionId, userId: this.userId });
		} catch (error) {
			this.#checkAccount(error);
			throw error;
		}
	}

	async flush() {
		if (this.#events.signal.aborted) return;
		clearTimeout(this.#pause);
		this.#pause = undefined;
		this.#recent.clear();
		if (!this.online || this.sending || (!this.queue.length && !this.#pendingWrites)) return;
		this.sending = true;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- used once, never shown
		const attempted = new Set<string>();
		try {
			// Answers release marks that waited on them, so keep going until nothing is ready.
			while (true) {
				let marks: QueuedMark[] = [];
				await this.#mutate((current) => {
					// Give new taps their usual half-second for undo.
					const ready = readyToSend(current).filter(
						(q) => !attempted.has(q.opId) && !this.#recent.has(q.opId)
					);
					if (!ready.length) return current;
					marks = ready.filter((q) => q.date === ready[0].date).slice(0, CHUNK);
					return withSent(
						current,
						marks.map((q) => q.opId)
					);
				});
				if (this.#events.signal.aborted) return;
				if (!marks.length) break;
				for (const mark of marks) attempted.add(mark.opId);
				const date = marks[0].date;
				const outcomes = await syncMarks({
					userId: this.userId,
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
						const copy = readCache<Roster>(phoneStore, key);
						if (!copy) continue;
						const { entries } = applyOutcomes(copy.session.id, copy.entries, marks, outcomes);
						writeCache(phoneStore, key, { ...copy, entries });
					}
					this.#notify(marks, outcomes);
					// Use the same storage event stream as the queue so peers see the
					// answers before settlement. No acknowledgement history is retained.
					const key = acknowledgementKey(this.userId);
					writeCache(phoneStore, key, { marks, outcomes });
					try {
						phoneStore.removeItem(key);
					} catch {
						// Storage may be blocked.
					}
					return settled(current, outcomes);
				});
				const names = new Map(marks.map((q) => [q.opId, q.fullName]));
				this.problems.push(
					...outcomes
						.filter((o) => o.result === 'review' || o.result === 'rejected')
						.map((o) => ({ ...o, fullName: names.get(o.opId) }))
				);
			}
			this.lastSync = Date.now();
			writeCache(phoneStore, lastSyncKey(this.userId), this.lastSync);
			this.online = navigator.onLine;
		} catch (error) {
			this.#checkAccount(error);
			// No signal or the server is unreachable: everything stays queued for the next try.
			this.online = navigator.onLine;
		} finally {
			this.sending = false;
		}
	}

	dismissProblems() {
		this.problems = [];
	}

	get stopped() {
		return this.#events.signal.aborted;
	}

	stop() {
		this.#events.abort();
		clearTimeout(this.#pause);
		clearInterval(this.#timer);
	}
}

let current: AttendanceSync | undefined;

export function currentSync(userId: string) {
	return current?.userId === userId ? current : undefined;
}

/** The one sync for whoever is signed in on this device. */
export function attendanceSync(userId: string) {
	if (current?.userId !== userId) {
		current?.stop();
		current = new AttendanceSync(userId);
	}
	return current;
}
