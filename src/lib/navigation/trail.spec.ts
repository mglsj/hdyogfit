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

describe('history numbers reused after going back', () => {
	// SvelteKit numbers a new page as the current number + 1, so after Back a new page can
	// reuse the number of a page that was dropped from the forward history.
	const push = (trail: Trail, id: number, url: string, leftBySubmit = false) =>
		arrive(trail, id, url, { leftBySubmit, traverse: false });
	const traverse = (trail: Trail, id: number, url: string) =>
		arrive(trail, id, url, { leftBySubmit: false, traverse: true });

	it('treats a new page with a reused number as new, not as the saved form it replaced', () => {
		let t = push(emptyTrail(), 100, '/members');
		t = push(t, 101, '/members/1/edit');
		t = push(t, 102, '/members/1', true); // saved the form
		t = traverse(t, 101, '/members/1/edit');
		t = traverse(t, 100, '/members');
		t = push(t, 101, '/members/2'); // a different member, reusing 101
		t = push(t, 102, '/finance/bills/9');
		// Back from the bill goes to member 2, which was never a saved form.
		expect(backSteps(t)).toBe(1);
	});

	it('keeps going back and forward through known pages', () => {
		let t = push(emptyTrail(), 100, '/members');
		t = push(t, 101, '/members/1');
		t = traverse(t, 100, '/members');
		t = traverse(t, 101, '/members/1');
		expect(t.entries.map((e) => e.url)).toEqual(['/members', '/members/1']);
		expect(backSteps(t)).toBe(1);
	});
});
