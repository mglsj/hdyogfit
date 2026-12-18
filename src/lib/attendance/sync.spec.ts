import { afterEach, expect, it, vi } from 'vitest';
import { attendanceSync } from '../../routes/(app)/attendance/sync.svelte';
import { readCache, rosterKey } from './queue';

const send = vi.hoisted(() => vi.fn());
vi.mock('../../routes/(app)/attendance/attendance.remote', () => ({ syncMarks: send }));

afterEach(() => {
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
	expect(storage.getItem).not.toHaveBeenCalled();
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
	expect(send).toHaveBeenCalledTimes(3);
	await vi.advanceTimersByTimeAsync(0);
	send.mockRejectedValueOnce(new Error('connection lost'));
	sync.mark({ ...mark, memberId: 'e' });
	await sync.flush();
	expect(sync.queue).toHaveLength(1);
	await vi.advanceTimersByTimeAsync(30_000);
	expect(send).toHaveBeenCalledTimes(5);
	expect(sync.queue).toEqual([]);
	sync.stop();
});
