import { describe, expect, it } from 'vitest';
import {
	addMonthsAnchored,
	coverageOn,
	dayTarget,
	nextRenewal,
	renewalSoon,
	type DailyPlan,
	type Period
} from './billing';

describe('monthly renewal dates', () => {
	it('anchors on the original day, clamping only in shorter months', () => {
		expect(addMonthsAnchored('2026-01-31', 1)).toBe('2026-02-28');
		expect(addMonthsAnchored('2026-01-31', 2)).toBe('2026-03-31');
		expect(addMonthsAnchored('2028-01-31', 1)).toBe('2028-02-29');
		expect(addMonthsAnchored('2026-11-15', 2)).toBe('2027-01-15');
	});

	it('renews 31 January on the last day of February, then 31 March', () => {
		expect(nextRenewal('2026-01-31', '2026-01-31')).toBe('2026-02-28');
		expect(nextRenewal('2026-01-31', '2026-02-28')).toBe('2026-03-31');
	});

	it('covers the start date and stops before the next renewal date', () => {
		const periods: Period[] = [{ from: '2026-01-31', to: '2026-02-28' }];
		expect(coverageOn(periods, '2026-01-31')).toEqual(periods[0]);
		expect(coverageOn(periods, '2026-02-27')).toEqual(periods[0]);
		expect(coverageOn(periods, '2026-02-28')).toBeUndefined();
	});

	it('treats a skipped month as a lapse, not a debt', () => {
		const periods: Period[] = [
			{ from: '2026-01-10', to: '2026-02-10' },
			{ from: '2026-03-10', to: '2026-04-10' }
		];
		expect(coverageOn(periods, '2026-02-20')).toBeUndefined();
		expect(coverageOn(periods, '2026-03-15')).toEqual(periods[1]);
	});

	it('flags a renewal coming up within seven days', () => {
		expect(renewalSoon('2026-06-08', '2026-06-01')).toBe(true);
		expect(renewalSoon('2026-06-09', '2026-06-01')).toBe(false);
		expect(renewalSoon('2026-05-31', '2026-06-01')).toBe(false);
	});
});

describe('day rates', () => {
	const rates = { parent: 5000, child: 3000 };
	const pair: DailyPlan = { memberIds: ['parent', 'child'], pairRatePaise: 7000 };
	const solo: DailyPlan = { memberIds: ['parent'], pairRatePaise: null };

	it('charges one attendee their individual rate', () => {
		expect(dayTarget(solo, rates, new Set(['parent']))).toBe(5000);
		expect(dayTarget(pair, rates, new Set(['parent']))).toBe(5000);
		expect(dayTarget(pair, rates, new Set(['child']))).toBe(3000);
	});

	it('charges the pair price when both attend the same day', () => {
		expect(dayTarget(pair, rates, new Set(['parent', 'child']))).toBe(7000);
	});

	it('charges nothing when nobody attends', () => {
		expect(dayTarget(pair, rates, new Set())).toBe(0);
	});
});
