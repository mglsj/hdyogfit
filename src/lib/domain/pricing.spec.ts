import { describe, expect, it } from 'vitest';
import { formatRupees, priceOn, rupeesToPaise } from './pricing';

const seniorPrices = [
	{ effectiveFrom: '2026-04-01', perClassPaise: 5000, monthlyPaise: 100000 },
	{ effectiveFrom: '2027-04-01', perClassPaise: 6000, monthlyPaise: 120000 }
];

describe('priceOn', () => {
	it('keeps the old price for dates before a new version starts', () => {
		expect(priceOn(seniorPrices, '2027-03-31')).toEqual({
			effectiveFrom: '2026-04-01',
			perClassPaise: 5000,
			monthlyPaise: 100000
		});
	});

	it('uses the new price from its effective date', () => {
		expect(priceOn(seniorPrices, '2027-04-01')?.monthlyPaise).toBe(120000);
	});

	it('has no price before the first version', () => {
		expect(priceOn(seniorPrices, '2026-03-31')).toBeUndefined();
	});
});

describe('money', () => {
	it('accepts only complete groups and amounts that fit an integer column', () => {
		expect(rupeesToPaise('  ₹ 1,00,000.05 ')).toBe(10000005);
		expect(rupeesToPaise('100,000')).toBe(10000000);
		expect(rupeesToPaise('21474836.47')).toBe(2147483647);
		for (const value of ['1,50', '500 00', '1,0000', '1₹2', '21474836.48', '9'.repeat(400)]) {
			expect(rupeesToPaise(value)).toBeNull();
		}
	});

	it('formats paise as Indian rupees without pointless decimals', () => {
		expect(formatRupees(100000)).toBe('₹1,000');
		expect(formatRupees(14000000)).toBe('₹1,40,000');
		expect(formatRupees(2050)).toBe('₹20.50');
	});

	it('converts typed rupee amounts to whole paise', () => {
		expect(rupeesToPaise('1,400')).toBe(140000);
		expect(rupeesToPaise('20.5')).toBe(2050);
		expect(rupeesToPaise('abc')).toBeNull();
		expect(rupeesToPaise('-5')).toBeNull();
	});
});
