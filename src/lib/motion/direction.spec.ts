import { expect, it } from 'vitest';
import { pageDirection } from './direction';

const roots = ['/', '/attendance', '/members', '/finance', '/more'];

it('follows the order of the bottom bar', () => {
	expect(pageDirection('/', '/members', roots)).toBe('next');
	expect(pageDirection('/finance', '/attendance', roots)).toBe('previous');
	// Back in the browser still moves the way the highlight does.
	expect(pageDirection('/', '/members', roots, -1)).toBe('next');
});

it('goes forward into a page and back out of it', () => {
	expect(pageDirection('/members', '/members/1', roots)).toBe('forward');
	expect(pageDirection('/members/1', '/members/1/edit', roots)).toBe('forward');
	expect(pageDirection('/members/1/edit', '/members/1', roots)).toBe('back');
	expect(pageDirection('/members/1', '/members', roots)).toBe('back');
	expect(pageDirection('/members/1', '/finance', roots)).toBe('back');
});

it('follows the browser between pages that are not one inside the other', () => {
	expect(pageDirection('/finance/bills/9', '/members/1', roots, -1)).toBe('back');
	expect(pageDirection('/members/1', '/finance/bills/9', roots, 1)).toBe('forward');
	expect(pageDirection('/members/1', '/finance/bills/9', roots)).toBe('forward');
});
