import { expect, it } from 'vitest';
import { applyOutcomes, forgetDeniedRoster } from './roster';
import { queueKey, rosterKey } from './queue';

it('forgets the refused class on 403 and all this user’s classes on 401', () => {
	const one = rosterKey('owner', 'a', '2026-06-01');
	const two = rosterKey('owner', 'b', '2026-06-01');
	const other = rosterKey('teacher', 'a', '2026-06-01');
	const keys = new Set([one, two, other, queueKey('owner')]);
	const store = {
		getItem: () => null,
		setItem: () => {},
		removeItem: (key: string) => keys.delete(key),
		key: (i: number) => [...keys][i] ?? null,
		get length() {
			return keys.size;
		}
	};
	forgetDeniedRoster(store, 'owner', one, 403);
	expect([...keys]).toEqual([two, other, queueKey('owner')]);
	forgetDeniedRoster(store, 'owner', one, 401);
	expect([...keys]).toEqual([other, queueKey('owner')]);
});

const entry = {
	memberId: 'm',
	fullName: 'Member',
	category: 'senior' as const,
	visitor: false,
	here: false,
	status: null,
	version: 0,
	elsewhere: null,
	renewal: null
};
const mark = {
	opId: 'op',
	memberId: 'm',
	sessionId: 's',
	batchId: 'b',
	date: '2026-06-01',
	intended: 'present' as const,
	queuedAt: 1,
	baseVersion: 0
};
const answer = {
	sessionId: 's',
	opId: 'op',
	result: 'applied' as const,
	detail: null,
	status: 'present' as const,
	version: 1
};

it('keeps the confirmed tick and version when the pending mark leaves the queue', () => {
	const result = applyOutcomes('s', [entry], [mark], [answer]);
	expect(result.entries).toEqual([{ ...entry, here: true, status: 'present', version: 1 }]);
	expect(result.refresh).toBe(false);
});

it('ignores failures, other sessions and older answers', () => {
	const newer = { ...entry, version: 2, here: true, status: 'absent' as const };
	expect(applyOutcomes('s', [newer], [mark], [answer]).entries).toEqual([newer]);
	expect(applyOutcomes('other', [entry], [mark], [answer]).entries).toEqual([entry]);
	expect(applyOutcomes('s', [entry], [mark], [{ ...answer, result: 'failed' }]).entries).toEqual([
		entry
	]);
});

it.each(['review', 'rejected'] as const)(
	'refreshes after %s and keeps the returned version',
	(result) => {
		const updated = applyOutcomes(
			's',
			[entry],
			[mark],
			[{ ...answer, sessionId: 'other', result }]
		);
		expect(updated.refresh).toBe(true);
		expect(updated.entries[0]).toMatchObject({ version: 1, status: 'present', here: false });
	}
);

it('keeps a new visitor visible during refresh', () => {
	const visitor = { ...mark, fullName: 'Guest', category: 'junior' as const };
	const updated = applyOutcomes('s', [], [visitor], [answer]);
	expect(updated.refresh).toBe(true);
	expect(updated.entries).toMatchObject([
		{ visitor: true, here: true, status: 'present', version: 1 }
	]);
});

it('refreshes without ticking the morning roster after a move to evening', () => {
	const moved = { ...answer, sessionId: 'evening', version: 2 };
	expect(applyOutcomes('s', [entry], [mark], [moved])).toMatchObject({
		entries: [{ here: false, version: 2 }],
		refresh: true
	});
	expect(
		applyOutcomes('s', [], [{ ...mark, fullName: 'Guest', category: 'junior' }], [moved]).entries
	).toEqual([]);
});
