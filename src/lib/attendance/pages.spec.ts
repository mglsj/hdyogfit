import { expect, it } from 'vitest';
import { fitsVersion, isPageCache, keptPath } from './pages';

const url = (path: string) => new URL(path, 'https://studio.test');

it('keeps the attendance pages for today only', () => {
	expect(keptPath(url('/attendance'))).toBe('/attendance');
	expect(keptPath(url('/attendance/0b1c-2d'))).toBe('/attendance/0b1c-2d');
	for (const other of ['/', '/members', '/attendance?date=2026-06-01', '/attendance/a/b', '/api/x'])
		expect(keptPath(url(other)), other).toBeUndefined();
});

it('only accepts a page whose files this version has', () => {
	const files = new Set(['/_app/immutable/entry/start.A1.js', '/_app/immutable/assets/0.B2.css']);
	const page = (...names: string[]) =>
		names.map((n) => `<link href="../_app/immutable/${n}">`).join('');
	expect(fitsVersion(page('entry/start.A1.js', 'assets/0.B2.css'), files)).toBe(true);
	expect(fitsVersion(page('entry/start.A1.js', 'assets/0.NEW.css'), files)).toBe(false);
	expect(fitsVersion('<p>Something went wrong</p>', files)).toBe(false);
});

it('recognises page copies of every version, and nothing else', () => {
	expect(['pages', 'pages-1', 'shell-1', 'pagesx'].filter(isPageCache)).toEqual([
		'pages',
		'pages-1'
	]);
});
