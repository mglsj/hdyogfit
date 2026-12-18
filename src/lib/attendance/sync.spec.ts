import { afterEach, expect, it, vi } from 'vitest';
import { attendanceSync } from '../../routes/(app)/attendance/sync.svelte';
import { loadQueue, readCache, rosterKey } from './queue';

const send = vi.hoisted(() => vi.fn());
vi.mock('../../routes/(app)/attendance/attendance.remote', () => ({ syncMarks: send }));

afterEach(() => {
	send.mockReset();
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
	send.mockImplementation(({ ops }: { ops: { opId: string }[] }) =>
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

async function twoTabs() {
	vi.useFakeTimers();
	const data = new Map<string, string>();
	const changes: Event[] = [];
	function record(key: string, value: string | null) {
		if (value === null) data.delete(key);
		else data.set(key, value);
		changes.push(Object.assign(new Event('storage'), { key, newValue: value }));
	}
	vi.stubGlobal('localStorage', {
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
		.mockImplementationOnce(({ ops }: { ops: { opId: string }[] }) => {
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
