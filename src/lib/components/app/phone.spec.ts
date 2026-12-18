import { describe, expect, it } from 'vitest';
import { nationalDigits } from './phone';

describe('a typed or pasted mobile number', () => {
	it('keeps the ten digits of a number in any common form', () => {
		expect(nationalDigits('9876543210')).toBe('9876543210');
		expect(nationalDigits('+91 98765 43210')).toBe('9876543210');
		expect(nationalDigits('091-98765-43210')).toBe('9876543210');
		expect(nationalDigits('09876543210')).toBe('9876543210');
	});

	it('keeps a part number as typed so far', () => {
		expect(nationalDigits('98765')).toBe('98765');
		expect(nationalDigits('')).toBe('');
	});

	it('refuses a number with digits left over instead of cutting it to a different one', () => {
		expect(nationalDigits('98765432109')).toBeNull();
		expect(nationalDigits('+91 98765 432109')).toBeNull();
	});
});
