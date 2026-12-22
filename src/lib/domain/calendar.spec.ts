import { describe, expect, it } from 'vitest';
import { sessionsOn, studioToday, type BatchPlan, type CalendarException } from './calendar';

const MON_SAT = [1, 2, 3, 4, 5, 6];

const morning: BatchPlan = {
	id: 'morning',
	activeFrom: '2026-04-01',
	activeUntil: null,
	schedules: [
		{ effectiveFrom: '2026-04-01', weekdays: MON_SAT, startTime: '05:45', endTime: '06:45' }
	]
};
const evening: BatchPlan = {
	id: 'evening',
	activeFrom: '2026-04-01',
	activeUntil: null,
	schedules: [
		{ effectiveFrom: '2026-04-01', weekdays: MON_SAT, startTime: '17:00', endTime: '18:00' }
	]
};

describe('sessionsOn', () => {
	it('runs both batches Monday to Saturday', () => {
		// 2026-06-01 is a Monday, 2026-06-06 a Saturday
		for (const date of ['2026-06-01', '2026-06-06']) {
			expect(sessionsOn(date, [morning, evening], [])).toEqual([
				{
					batchId: 'morning',
					date,
					startTime: '05:45',
					endTime: '06:45',
					status: 'scheduled',
					reason: null
				},
				{
					batchId: 'evening',
					date,
					startTime: '17:00',
					endTime: '18:00',
					status: 'scheduled',
					reason: null
				}
			]);
		}
	});

	it('runs no class on Sunday by default', () => {
		expect(sessionsOn('2026-06-07', [morning, evening], [])).toEqual([]);
	});

	it('applies a schedule change only from its effective date, keeping earlier history', () => {
		const changed: BatchPlan = {
			...evening,
			schedules: [
				...evening.schedules,
				{ effectiveFrom: '2026-07-01', weekdays: MON_SAT, startTime: '18:00', endTime: '19:00' }
			]
		};
		expect(sessionsOn('2026-06-30', [changed], [])[0].startTime).toBe('17:00');
		expect(sessionsOn('2026-07-01', [changed], [])[0].startTime).toBe('18:00');
	});

	it('marks every batch cancelled on a studio-wide holiday, keeping the reason', () => {
		const diwali: CalendarException = {
			date: '2026-11-09',
			batchId: null,
			kind: 'holiday',
			reason: 'Diwali'
		};
		const sessions = sessionsOn('2026-11-09', [morning, evening], [diwali]);
		expect(sessions.map((s) => [s.batchId, s.status, s.reason])).toEqual([
			['morning', 'cancelled', 'Diwali'],
			['evening', 'cancelled', 'Diwali']
		]);
	});

	it('cancels only the named batch', () => {
		const cancel: CalendarException = {
			date: '2026-06-01',
			batchId: 'evening',
			kind: 'cancelled',
			reason: 'Teacher unwell'
		};
		const sessions = sessionsOn('2026-06-01', [morning, evening], [cancel]);
		expect(sessions.map((s) => s.status)).toEqual(['scheduled', 'cancelled']);
	});

	it('moves a rescheduled class to its new time', () => {
		const moved: CalendarException = {
			date: '2026-06-01',
			batchId: 'morning',
			kind: 'rescheduled',
			startTime: '07:00',
			endTime: '08:00',
			reason: 'Hall booked early'
		};
		expect(sessionsOn('2026-06-01', [morning], [moved])).toEqual([
			{
				batchId: 'morning',
				date: '2026-06-01',
				startTime: '07:00',
				endTime: '08:00',
				status: 'rescheduled',
				reason: 'Hall booked early'
			}
		]);
	});

	it('keeps a moved class at its time when the timetable later gains that weekday', () => {
		const daily = {
			...morning,
			schedules: morning.schedules.map((v) => ({ ...v, weekdays: [1, 2, 3, 4, 5, 6, 7] }))
		};
		const moved: CalendarException = {
			date: '2026-06-21',
			batchId: morning.id,
			kind: 'special',
			startTime: '10:00',
			endTime: '11:00',
			otherDate: '2026-06-20',
			reason: null
		};
		expect(sessionsOn('2026-06-21', [daily], [moved])).toMatchObject([
			{ status: 'special', startTime: '10:00', endTime: '11:00' }
		]);
	});

	it('adds a special class even on a Sunday', () => {
		const special: CalendarException = {
			date: '2026-06-21',
			batchId: 'morning',
			kind: 'special',
			startTime: '06:00',
			endTime: '07:30',
			reason: 'International Yoga Day'
		};
		expect(sessionsOn('2026-06-21', [morning, evening], [special])).toEqual([
			{
				batchId: 'morning',
				date: '2026-06-21',
				startTime: '06:00',
				endTime: '07:30',
				status: 'special',
				reason: 'International Yoga Day'
			}
		]);
	});

	it('ignores exceptions for other dates', () => {
		const other: CalendarException = {
			date: '2026-06-02',
			batchId: null,
			kind: 'holiday',
			reason: 'x'
		};
		expect(sessionsOn('2026-06-01', [morning], [other])[0].status).toBe('scheduled');
	});

	it('skips a batch outside its active dates', () => {
		const ended: BatchPlan = { ...morning, activeUntil: '2026-06-30' };
		expect(sessionsOn('2026-03-31', [morning], [])).toEqual([]);
		expect(sessionsOn('2026-06-30', [ended], [])).toHaveLength(1);
		expect(sessionsOn('2026-07-01', [ended], [])).toEqual([]);
	});
});

describe('studioToday', () => {
	it('uses Asia/Kolkata, so 19:00 UTC is already the next studio day', () => {
		expect(studioToday(new Date('2026-04-30T19:00:00Z'))).toBe('2026-05-01');
	});

	it('stays on the same day before Kolkata midnight', () => {
		expect(studioToday(new Date('2026-04-30T18:00:00Z'))).toBe('2026-04-30');
	});
});
