import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { activateUser, clearDevice } from './device';
import { lastSyncKey, queueKey, rosterKey } from './queue';
import { beforeSignOut, signOut } from '../components/app/sign-out';

vi.mock('#lib/paraglide/messages.js', () => ({
	m: { attendance_signout_unsent: () => 'Wait?', no_internet: () => 'No internet' }
}));
vi.mock('../../routes/(app)/attendance/attendance.remote', () => ({}));

const active = 'hyf:active-user';
const removePages = vi.fn<(name: string) => Promise<boolean>>(() => Promise.resolve(true));
const reload = vi.fn();
const stop = vi.fn();
let events: EventTarget;

beforeEach(() => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value),
		removeItem: (key: string) => data.delete(key),
		key: (i: number) => [...data.keys()][i] ?? null,
		get length() {
			return data.size;
		}
	});
	events = new EventTarget();
	vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
	vi.stubGlobal('location', { reload });
	vi.stubGlobal('caches', {
		keys: () => Promise.resolve(['shell-2', 'pages-2', 'pages-next']),
		delete: removePages
	});
});

afterEach(() => {
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

it.each(['next', null])('stops and reloads once when the active user becomes %s', (value) => {
	const dispose = activateUser('owner', stop);
	expect(localStorage.getItem(active)).toBe('owner');
	const notify = (newValue: string | null) =>
		events.dispatchEvent(Object.assign(new Event('storage'), { key: active, newValue }));
	notify('owner');
	expect(reload).not.toHaveBeenCalled();
	if (value) localStorage.setItem(active, value);
	else localStorage.removeItem(active);
	notify(value);
	notify(value);
	expect(stop).toHaveBeenCalledOnce();
	expect(reload).toHaveBeenCalledOnce();
	dispose();
});

it('leaves a cancelled sign-out alone and keeps unsent ticks after confirmation', () => {
	localStorage.setItem(active, 'owner');
	localStorage.setItem(queueKey('owner'), '[{"opId":"one"}]');
	const event = new Event('submit', { cancelable: true }) as SubmitEvent;
	vi.stubGlobal('confirm', () => false);
	beforeSignOut(event, 'owner');
	expect(event.defaultPrevented).toBe(true);
	expect(localStorage.getItem(active)).toBe('owner');
	expect(removePages).not.toHaveBeenCalled();
	vi.stubGlobal('confirm', () => true);
	beforeSignOut(new Event('submit') as SubmitEvent, 'owner');
	expect(localStorage.getItem(active)).toBe('owner');
	expect(localStorage.getItem(queueKey('owner'))).toBe('[{"opId":"one"}]');
});

it('clears the phone as soon as signing out works, and not when it fails', async () => {
	localStorage.setItem(active, 'owner');
	const assign = vi.fn();
	vi.stubGlobal('location', { reload, assign });
	vi.stubGlobal('alert', vi.fn());
	const leave = () => signOut(new Event('submit', { cancelable: true }) as SubmitEvent, 'owner');
	vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
	await leave();
	expect(alert).toHaveBeenCalledWith('No internet');
	expect(localStorage.getItem(active)).toBe('owner');
	expect(assign).not.toHaveBeenCalled();
	vi.stubGlobal('fetch', () => Promise.resolve({ type: 'opaqueredirect' }));
	await leave();
	expect(localStorage.getItem(active)).toBeNull();
	expect(assign).toHaveBeenCalledWith('/login');
});

it('does not let an offline page for a former user take the phone back', () => {
	localStorage.setItem(active, 'parent');
	vi.stubGlobal('navigator', { onLine: false });
	activateUser('owner', stop)();
	expect(localStorage.getItem(active)).toBe('parent');
	expect(stop).toHaveBeenCalledOnce();
	expect(reload).not.toHaveBeenCalled();
});

it('keeps queues across switches and forgets private copies on login', async () => {
	const old = rosterKey('old', 'b', '2026-06-01');
	const mine = rosterKey('owner', 'b', '2026-06-01');
	localStorage.setItem(active, 'old');
	for (const key of [old, mine, lastSyncKey('old'), queueKey('old'), queueKey('owner')])
		localStorage.setItem(key, 'kept');
	activateUser('owner', stop)();
	expect(localStorage.getItem(old)).toBeNull();
	expect(localStorage.getItem(lastSyncKey('old'))).toBeNull();
	expect(localStorage.getItem(mine)).toBe('kept');
	const pages = [['pages-2'], ['pages-next']];
	await vi.waitFor(() => expect(removePages.mock.calls).toEqual(pages));
	activateUser('owner', stop)();
	await new Promise((done) => setTimeout(done, 10));
	expect(removePages.mock.calls).toEqual(pages);
	clearDevice();
	expect(localStorage.getItem(active)).toBeNull();
	expect(localStorage.getItem(mine)).toBeNull();
	await vi.waitFor(() => expect(removePages.mock.calls).toEqual([...pages, ...pages]));
	expect(localStorage.getItem(queueKey('old'))).toBe('kept');
	expect(localStorage.getItem(queueKey('owner'))).toBe('kept');
});

it('tells an open tab about a new person even when storage is blocked', async () => {
	const blocked = () => {
		throw new DOMException('blocked', 'SecurityError');
	};
	vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
	activateUser('owner', stop);
	const sameUser = activateUser('owner', vi.fn());
	await new Promise((done) => setTimeout(done, 20));
	expect(reload).not.toHaveBeenCalled();
	sameUser();
	clearDevice();
	await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
	expect(reload).toHaveBeenCalledOnce();
});
