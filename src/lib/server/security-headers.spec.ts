import { describe, expect, it } from 'vitest';
import { secureHeaders } from './security-headers';

const signedIn = { https: true, signedIn: true };

describe('security headers', () => {
	it('keeps other sites from framing the app and personal pages from being stored', () => {
		const { headers } = secureHeaders(new Response('page'), signedIn);
		expect(headers.get('x-frame-options')).toBe('DENY');
		expect(headers.get('x-content-type-options')).toBe('nosniff');
		expect(headers.get('strict-transport-security')).toContain('max-age=');
		expect(headers.get('cache-control')).toBe('private, no-store');
	});

	it('keeps the status, cookies and caching the answer already had', async () => {
		const response = new Response('body', {
			status: 201,
			headers: { 'cache-control': 'no-cache' }
		});
		response.headers.append('set-cookie', 'a=1');
		response.headers.append('set-cookie', 'b=2');
		const answer = secureHeaders(response, signedIn);
		expect(answer.status).toBe(201);
		expect(answer.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
		expect(answer.headers.get('cache-control')).toBe('no-cache');
		expect(await answer.text()).toBe('body');
	});

	it('works on redirects, whose headers cannot be changed', () => {
		const answer = secureHeaders(Response.redirect('https://example.com/', 302), signedIn);
		expect(answer.status).toBe(302);
		expect(answer.headers.get('location')).toBe('https://example.com/');
		expect(answer.headers.get('x-frame-options')).toBe('DENY');
	});

	it('leaves the sign-in page and local http alone', () => {
		const { headers } = secureHeaders(new Response(''), { https: false, signedIn: false });
		expect(headers.has('strict-transport-security')).toBe(false);
		expect(headers.has('cache-control')).toBe(false);
	});
});
