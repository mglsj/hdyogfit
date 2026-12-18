import { describe, expect, it } from 'vitest';
import { arrive, backSteps, emptyTrail, type Trail } from './trail';

/** History entry ids are unique numbers, not positions. */
const go = (trail: Trail, id: number, url: string, leftBySubmit = false) =>
	arrive(trail, id, url, { leftBySubmit });

describe('Back button trail', () => {
	it('has nowhere to go back to on the first page', () => {
		expect(backSteps(go(emptyTrail(), 900, '/members/1'))).toBeNull();
	});

	it('goes back to the page someone came from', () => {
		let t = go(emptyTrail(), 900, '/members');
		t = go(t, 905, '/members/1');
		t = go(t, 901, '/finance/bills/9');
		expect(backSteps(t)).toBe(1);
	});

	it('skips a form that was saved', () => {
		let t = go(emptyTrail(), 10, '/members/1');
		t = go(t, 11, '/members/1/edit');
		t = go(t, 12, '/members/1', true);
		// Back from the member goes to where they were before the form: nowhere here.
		expect(backSteps(t)).toBeNull();

		t = go(emptyTrail(), 20, '/members');
		t = go(t, 21, '/members/1');
		t = go(t, 22, '/members/1/edit');
		t = go(t, 23, '/members/1', true);
		// The member page before the form is the same page: back to the list.
		expect(backSteps(t)).toBe(3);
	});

	it('keeps a form that was only looked at', () => {
		let t = go(emptyTrail(), 1, '/members/1');
		t = go(t, 2, '/members/1/edit');
		t = go(t, 3, '/finance/bills/9');
		expect(backSteps(t)).toBe(1);
	});

	it('follows the browser back and forward', () => {
		let t = go(emptyTrail(), 1, '/');
		t = go(t, 2, '/members');
		t = go(t, 3, '/members/1');
		t = go(t, 2, '/members');
		expect(backSteps(t)).toBe(1);
		// Forward pages stay until something new is opened.
		t = go(t, 3, '/members/1');
		expect(backSteps(t)).toBe(1);
		expect(t.at).toBe(2);
	});

	it('forgets old forward pages when a new page is opened', () => {
		let t = go(emptyTrail(), 1, '/');
		t = go(t, 2, '/members');
		t = go(t, 3, '/members/1');
		t = go(t, 1, '/');
		t = go(t, 4, '/finance');
		expect(t.entries.map((e) => e.url)).toEqual(['/', '/finance']);
		expect(backSteps(t)).toBe(1);
	});

	it('updates the address when filters change in place', () => {
		let t = go(emptyTrail(), 1, '/members/1');
		t = go(t, 2, '/members');
		t = go(t, 2, '/members?status=inactive');
		expect(t.entries.at(-1)?.url).toBe('/members?status=inactive');
		expect(backSteps(t)).toBe(1);
	});

	it('picks up again after a reload', () => {
		let t = go(emptyTrail(), 1, '/members');
		t = go(t, 2, '/members/1');
		t = go(t, 2, '/members/1');
		expect(backSteps(t)).toBe(1);
	});
});
