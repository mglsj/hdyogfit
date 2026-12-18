import { describe, expect, it } from 'vitest';
import { formatPhone, telLink, whatsappLink } from './format';

describe('mobile numbers stored as ten digits', () => {
	it('shows them in two groups of five', () => {
		expect(formatPhone('9876543210')).toBe('98765 43210');
		expect(formatPhone('+919876543210')).toBe('98765 43210');
	});

	it('calls and chats with the Indian country code added', () => {
		expect(telLink('9876543210')).toBe('tel:+919876543210');
		expect(whatsappLink('9876543210')).toBe('https://wa.me/919876543210');
		// Numbers saved before the change still work.
		expect(telLink('+919876543210')).toBe('tel:+919876543210');
		expect(whatsappLink('+919876543210')).toBe('https://wa.me/919876543210');
	});
});
