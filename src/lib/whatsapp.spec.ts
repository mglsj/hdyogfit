import { describe, expect, it } from 'vitest';
import { waLink, waNumber } from './whatsapp';

describe('waNumber', () => {
	it.each(['9876543210', '09876543210', '919876543210', '+91 98765-43210'])(
		'normalizes %s',
		(phone) => {
			expect(waNumber(phone)).toBe('919876543210');
		}
	);
	it.each([
		'',
		'12345',
		'19876543210',
		'449876543210',
		'9198765432100',
		'98765x43210',
		'(98765)43210'
	])('rejects %s', (phone) => {
		expect(waNumber(phone)).toBeNull();
	});
});

describe('waLink', () => {
	it('encodes the message once for a direct chat', () => {
		const text = 'नमस्ते A & B!\n₹500 + 5%';
		expect(waLink(text, '9876543210')).toBe(
			'https://wa.me/919876543210?text=' + encodeURIComponent(text)
		);
	});
	it.each([undefined, null, '', 'invalid'])('lets staff pick a chat for %s', (phone) => {
		expect(waLink('Hello there', phone)).toBe('https://wa.me/?text=Hello%20there');
	});
});
