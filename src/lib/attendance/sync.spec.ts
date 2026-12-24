import { afterEach, expect, it, vi } from 'vitest';
import { attendanceSync } from '../../routes/(app)/attendance/sync.svelte';
import { loadQueue, queueKey, readCache, rosterKey } from './queue';

type Sent = { userId: string; date: string; ops: { opId: string; memberId: string }[] };
const send = vi.hoisted(() => vi.fn<(sent: Sent) => unknown>());
const close = vi.hoisted(() => vi.fn());
vi.mock('../../routes/(app)/attendance/attendance.remote', () => ({
	syncMarks: send,
	closeClass: close
}));

afterEach(() => {
	send.mockReset();
	close.mockReset();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('batches taps and updates the cached roster before clearing pending marks', async () => {
	vi.useFakeTimers();
	const data = new Map<string, string>();
	const storage = {
		getItem: vi.fn((key: string) => data.get(key) ?? null),
		setItem: (key: string, value: string) => data.set(key, value),
		removeItem: (key: string) => data.delete(key)
	};
	vi.stubGlobal('localStorage', storage);
	vi.stubGlobal('navigator', { onLine: true });
	const events = new EventTarget();
	vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
	const sync = attendanceSync('test');
	const mark = {
		date: '2026-06-01',
		batchId: 'b',
		sessionId: 's',
		memberId: 'a',
		intended: 'present' as const,
		baseVersion: 0
	};
	const key = rosterKey('test', 'b', mark.date);
	data.set(key, JSON.stringify({ session: { id: 's' }, entries: [{ memberId: 'a', version: 0 }] }));
	send.mockImplementation(({ ops }) =>
		ops.map(({ opId }) => ({
			opId,
			sessionId: 's',
			result: 'applied',
			status: 'present',
			version: 1,
			detail: null
		}))
	);
	const acknowledged = vi.fn(() => sync.queue.length);
	sync.onSynced(acknowledged);
	storage.getItem.mockClear();
	sync.mark(mark);
	await vi.advanceTimersByTimeAsync(400);
	sync.mark({ ...mark, memberId: 'b' });
	await vi.advanceTimersByTimeAsync(499);
	expect(storage.getItem).not.toHaveBeenCalledWith(key);
	expect(send).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	expect(send).toHaveBeenCalledTimes(1);
	expect(acknowledged).toHaveReturnedWith(2);
	expect(sync.queue).toEqual([]);
	expect(readCache(localStorage, key)).toMatchObject({
		entries: [{ memberId: 'a', here: true, status: 'present', version: 1 }]
	});
	sync.mark({ ...mark, memberId: 'c' });
	await sync.flush();
	expect(send).toHaveBeenCalledTimes(2);
	events.dispatchEvent(new Event('offline'));
	sync.mark({ ...mark, memberId: 'd' });
	await vi.advanceTimersByTimeAsync(500);
	expect(send).toHaveBeenCalledTimes(2);
	events.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(0);
	expect(send).toHaveBeenCalledTimes(3);
	send.mockRejectedValueOnce(new Error('connection lost'));
	sync.mark({ ...mark, memberId: 'e' });
	await sync.flush();
	expect(sync.queue).toHaveLength(1);
	await vi.advanceTimersByTimeAsync(30_000);
	expect(send).toHaveBeenCalledTimes(5);
	expect(sync.queue).toEqual([]);
	sync.stop();
});

async function twoTabs(data = new Map<string, string>()) {
	vi.useFakeTimers();
	const changes: Event[] = [];
	function record(key: string, value: string | null) {
		if (value === null) data.delete(key);
		else data.set(key, value);
		changes.push(Object.assign(new Event('storage'), { key, newValue: value }));
	}
	vi.stubGlobal('localStorage', {
		key: (i: number) => [...data.keys()][i] ?? null,
		get length() {
			return data.size;
		},
		getItem: (key: string) => data.get(key) ?? null,
		setItem: record,
		removeItem: (key: string) => record(key, null)
	});
	let tail = Promise.resolve();
	const locks = {
		request: vi.fn((_key: string, run: () => void) => {
			const next = tail.then(run);
			tail = next;
			return next;
		})
	};
	vi.stubGlobal('navigator', { onLine: false, locks });
	async function open() {
		vi.resetModules();
		const events = new EventTarget();
		vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
		const { attendanceSync } = await import('../../routes/(app)/attendance/sync.svelte');
		return { sync: attendanceSync('tabs'), events };
	}
	const first = await open();
	const second = await open();
	const mark = {
		date: '2026-06-01',
		batchId: 'b',
		sessionId: 's',
		memberId: 'a',
		intended: 'present' as const,
		baseVersion: 0
	};
	return {
		first,
		second,
		mark,
		locks,
		deliver: () => {
			for (const event of changes.splice(0)) second.events.dispatchEvent(event);
		}
	};
}

it('drops only copies older than seven studio days and retries a full phone once', async () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date('2026-06-09T08:00:00Z'));
	const old = rosterKey('tabs', 'b', '2026-06-01');
	const recent = rosterKey('tabs', 'b', '2026-06-02');
	const data = new Map([
		[old, '{}'],
		[recent, '{}'],
		['hyf:other:queue', '[]']
	]);
	const { first, second, mark } = await twoTabs(data);
	expect(data.has(old)).toBe(false);
	expect(data.has(recent)).toBe(true);
	const write = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
		throw new Error('full');
	});
	first.sync.mark(mark);
	await vi.advanceTimersByTimeAsync(0);
	expect(write).toHaveBeenCalledTimes(2);
	expect(data.has(recent)).toBe(false);
	expect(data.has('hyf:other:queue')).toBe(true);
	expect(loadQueue(localStorage, 'tabs')).toHaveLength(1);
	first.sync.stop();
	second.sync.stop();
});

it('merges unsaved taps with another tab and never resends an answered tick', async () => {
	const { first, second, mark, deliver } = await twoTabs();
	const { sync } = second;
	first.sync.mark(mark);
	await vi.advanceTimersByTimeAsync(0);
	const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
		throw new Error('blocked');
	});
	sync.mark({ ...mark, memberId: 'b' });
	await vi.advanceTimersByTimeAsync(0);
	deliver();
	expect(sync.storageFailed).toBe(true);
	expect(sync.queue).toHaveLength(2);
	send.mockImplementation(({ ops }) =>
		ops.map(({ opId, memberId }) => ({
			opId,
			result: memberId === 'a' ? 'applied' : 'failed',
			version: 1
		}))
	);
	sync.online = true;
	await sync.flush();
	expect(sync.queue).toMatchObject([{ memberId: 'b' }]);
	write.mockRestore();
	sync.online = true;
	await sync.flush();
	expect(send.mock.calls[1][0].ops).toMatchObject([{ memberId: 'b' }]);
	expect(sync.storageFailed).toBe(false);
	expect(loadQueue(localStorage, 'tabs')).toMatchObject([{ memberId: 'b' }]);
	first.sync.stop();
	sync.stop();
});

it('still sends from memory when browser privacy settings block storage and locks', async () => {
	const { first, second, mark } = await twoTabs();
	const blocked = () => {
		throw new DOMException('blocked', 'SecurityError');
	};
	vi.stubGlobal('navigator', {
		onLine: true,
		get locks() {
			return blocked();
		}
	});
	vi.stubGlobal('localStorage', {
		getItem: blocked,
		setItem: blocked,
		removeItem: blocked,
		get length() {
			return blocked();
		}
	});
	first.sync.mark(mark);
	expect(first.sync.queue).toHaveLength(1);
	expect(first.sync.storageFailed).toBe(true);
	first.sync.online = true;
	send.mockResolvedValueOnce([{ opId: first.sync.queue[0].opId, result: 'applied', version: 1 }]);
	await first.sync.flush();
	expect(send).toHaveBeenCalledOnce();
	expect(first.sync.queue).toEqual([]);
	first.sync.stop();
	second.sync.stop();
});

it('honours another tab’s answer even when its queue removal fails', async () => {
	const { first, second, mark, deliver } = await twoTabs();
	first.sync.mark(mark);
	await vi.advanceTimersByTimeAsync(0);
	deliver();
	const remove = localStorage.removeItem.bind(localStorage);
	vi.spyOn(localStorage, 'removeItem').mockImplementation((key) => {
		if (key.endsWith(':queue')) throw new Error('blocked');
		remove(key);
	});
	send.mockResolvedValueOnce([{ opId: first.sync.queue[0].opId, result: 'applied', version: 1 }]);
	first.sync.online = true;
	await first.sync.flush();
	deliver();
	expect(second.sync.queue).toEqual([]);
	second.sync.mark({ ...mark, memberId: 'b' });
	await vi.advanceTimersByTimeAsync(0);
	expect(second.sync.queue).toMatchObject([{ memberId: 'b' }]);
	first.sync.stop();
	second.sync.stop();
});

it('doesn’t bring back a waiting tick that another tab undid', async () => {
	const { first, second, mark } = await twoTabs();
	const key = queueKey('tabs');
	const tick = { ...mark, opId: 'tick', queuedAt: 0, sentAt: 1 };
	const undo = { ...mark, opId: 'undo', queuedAt: 0, intended: 'absent', after: 'tick' };
	const tell = (key: string, newValue: string | null) =>
		second.events.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }));
	localStorage.setItem(key, JSON.stringify([tick, undo]));
	// The answer is heard before the other tab's shorter queue can be read.
	const outcomes = [
		{ opId: 'tick', sessionId: 's', result: 'applied', status: 'present', version: 1 }
	];
	tell(key + ':ack', JSON.stringify({ marks: [tick], outcomes }));
	expect(second.sync.queue).toMatchObject([{ opId: 'undo', baseVersion: 1 }]);
	localStorage.removeItem(key);
	tell(key, null);
	expect(second.sync.queue).toEqual([]);
	first.sync.stop();
	second.sync.stop();
});

it('finishes as the queue owner and reloads on an account change', async () => {
	const { first, second } = await twoTabs();
	const reload = vi.fn();
	vi.stubGlobal('location', { reload });
	close.mockRejectedValueOnce({ status: 409 });
	await expect(first.sync.finish('s')).rejects.toMatchObject({ status: 409 });
	expect(close).toHaveBeenCalledWith({ sessionId: 's', userId: 'tabs' });
	expect(reload).toHaveBeenCalledOnce();
	second.sync.stop();
});

it('sends the queue owner and stops on a changed account without settling', async () => {
	const { first, second, mark } = await twoTabs();
	const reload = vi.fn();
	vi.stubGlobal('location', { reload });
	send.mockRejectedValueOnce({ status: 409 });
	first.sync.mark(mark);
	first.sync.online = true;
	await first.sync.flush();
	expect(send.mock.calls[0][0].userId).toBe('tabs');
	expect(reload).toHaveBeenCalledOnce();
	first.events.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(30_000);
	expect(send).toHaveBeenCalledOnce();
	expect(loadQueue(localStorage, 'tabs')).toHaveLength(1);
	second.sync.stop();
});

it('still gives a new tap time to be undone while an older tick is sending', async () => {
	const { first, second, mark } = await twoTabs();
	const { sync } = first;
	sync.mark(mark);
	send.mockImplementationOnce(({ ops }) => {
		sync.mark({ ...mark, memberId: 'b' });
		return [{ opId: ops[0].opId, result: 'applied', version: 1 }];
	});
	sync.online = true;
	await sync.flush();
	sync.mark({ ...mark, memberId: 'b', intended: 'absent' });
	await vi.advanceTimersByTimeAsync(500);
	expect(send).toHaveBeenCalledOnce();
	expect(sync.queue).toEqual([]);
	sync.stop();
	second.sync.stop();
});

it('tries each ready tick once across chunks and dates even if one fails', async () => {
	const { first, second, mark } = await twoTabs();
	const { sync } = first;
	for (let i = 0; i < 101; i++) sync.mark({ ...mark, memberId: String(i) });
	sync.mark({ ...mark, date: '2026-06-02', sessionId: 'next' });
	const tried: string[] = [];
	send.mockImplementation(({ ops }) =>
		ops.map(({ opId, memberId }) => {
			tried.push(memberId);
			return { opId, result: memberId === '0' ? 'failed' : 'applied', version: 1 };
		})
	);
	sync.online = true;
	await sync.flush();
	expect(tried).toEqual([...Array.from({ length: 101 }, (_, i) => String(i)), 'a']);
	expect(sync.queue).toMatchObject([{ memberId: '0' }]);
	sync.mark({ ...mark, memberId: '0', intended: 'absent' });
	sync.online = true;
	await sync.flush();
	expect(tried.slice(102)).toEqual(['0']);
	expect(sync.queue[1].after).toBe(sync.queue[0].opId);
	sync.stop();
	second.sync.stop();
});

it('keeps both offline taps and a third tap during settlement without storage events', async () => {
	const { first, second, mark, locks } = await twoTabs();
	const members = () => loadQueue(localStorage, 'tabs').map((q) => q.memberId);
	first.sync.mark(mark);
	second.sync.mark({ ...mark, memberId: 'b' });
	expect(first.sync.queue).toMatchObject([{ memberId: 'a' }]);
	await vi.advanceTimersByTimeAsync(0);
	expect(members()).toEqual(['a', 'b']);
	expect(locks.request).toHaveBeenCalled();
	send
		.mockImplementationOnce(({ ops }) => {
			second.sync.mark({ ...mark, memberId: 'c' });
			return ops.map(({ opId }) => ({
				opId,
				sessionId: 's',
				result: 'applied',
				status: 'present',
				version: 1,
				detail: null
			}));
		})
		.mockRejectedValueOnce(new Error('offline'));
	first.sync.online = true;
	await first.sync.flush();
	expect(members()).toEqual(['c']);
	first.sync.stop();
	second.sync.stop();
});

it('applies an acknowledgement from another tab before dropping the pending tick', async () => {
	const { first, second, mark, deliver } = await twoTabs();
	first.sync.mark(mark);
	await vi.advanceTimersByTimeAsync(0);
	deliver();
	expect(second.sync.queue).toHaveLength(1);
	const received = vi.fn(() => second.sync.queue.length);
	second.sync.onSynced(received);
	send.mockResolvedValueOnce([
		{
			opId: first.sync.queue[0].opId,
			sessionId: 's',
			result: 'applied',
			status: 'present',
			version: 1,
			detail: null
		}
	]);
	first.sync.online = true;
	await first.sync.flush();
	deliver();
	expect(received).toHaveReturnedWith(1);
	expect(received).toHaveBeenCalledWith(
		[expect.objectContaining({ memberId: 'a' })],
		[expect.objectContaining({ status: 'present', version: 1 })]
	);
	expect(second.sync.queue).toEqual([]);
	first.sync.stop();
	second.sync.stop();
});
