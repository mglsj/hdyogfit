import { afterEach, expect, it, vi } from 'vitest';
import { attendanceSync } from '../../../routes/(app)/attendance/sync.svelte';
import { beforeSignOut } from './sign-out';

vi.mock('../../../routes/(app)/attendance/attendance.remote', () => ({
	syncMarks: vi.fn(),
	closeClass: vi.fn()
}));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('goes on saving ticks when signing out fails for lack of signal', async () => {
	vi.useFakeTimers();
	const data = new Map([['hyf:active-user', 'u']]);
	vi.stubGlobal('localStorage', {
		key: (i: number) => [...data.keys()][i] ?? null,
		get length() {
			return data.size;
		},
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value),
		removeItem: (key: string) => data.delete(key)
	});
	vi.stubGlobal('navigator', { onLine: false });
	vi.stubGlobal('addEventListener', () => {});
	const sync = attendanceSync('u');
	const event = new Event('submit') as SubmitEvent;
	beforeSignOut(event, 'u');
	expect(event.defaultPrevented).toBe(false);
	expect(data.get('hyf:active-user')).toBe('u');
	sync.mark({
		date: '2026-06-01',
		batchId: 'b',
		sessionId: 's',
		memberId: 'a',
		intended: 'present',
		baseVersion: 0
	});
	await vi.advanceTimersByTimeAsync(0);
	expect(sync.queue).toHaveLength(1);
	sync.stop();
});
