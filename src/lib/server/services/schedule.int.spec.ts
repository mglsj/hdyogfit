import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvent } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import {
	addCalendarException,
	classesOn,
	createBatch,
	listBatches,
	removeCalendarException,
	setBatchSchedule
} from './schedule';
import { ForbiddenError, RuleError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
});

const morningInput = {
	name: 'Morning',
	capacity: 30,
	eligibility: 'all' as const,
	activeFrom: '2026-04-01',
	weekdays: [1, 2, 3, 4, 5, 6],
	startTime: '05:45',
	endTime: '06:45',
	instructorUserId: null
};

describe('schedule service', () => {
	it('creates a batch whose classes run on its weekdays', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		expect(await classesOn(database.db, '2026-06-01')).toEqual([
			expect.objectContaining({
				batchId: id,
				batchName: 'Morning',
				startTime: '05:45',
				status: 'scheduled'
			})
		]);
		expect(await classesOn(database.db, '2026-06-07')).toEqual([]);
	});

	it('keeps old timings for past dates after a schedule change', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await setBatchSchedule(
			database,
			owner,
			{
				batchId: id,
				effectiveFrom: '2026-07-01',
				weekdays: [1, 2, 3, 4, 5],
				startTime: '06:00',
				endTime: '07:00'
			},
			'2026-06-01'
		);
		expect((await classesOn(database.db, '2026-06-30'))[0].startTime).toBe('05:45');
		expect((await classesOn(database.db, '2026-07-01'))[0].startTime).toBe('06:00');
		// Saturday dropped from July
		expect(await classesOn(database.db, '2026-07-04')).toEqual([]);
		const [listed] = await listBatches(database.db);
		expect(listed.schedules.map((s) => s.effectiveFrom)).toEqual(['2026-04-01', '2026-07-01']);
	});

	it('cancels classes on a holiday and restores them when the holiday is removed', async () => {
		await createBatch(database, owner, morningInput);
		const { id } = await addCalendarException(database, owner, {
			date: '2026-11-09',
			batchId: null,
			kind: 'holiday',
			reason: 'Diwali'
		});
		expect((await classesOn(database.db, '2026-11-09'))[0]).toMatchObject({
			status: 'cancelled',
			reason: 'Diwali'
		});
		await removeCalendarException(database, owner, id);
		expect((await classesOn(database.db, '2026-11-09'))[0].status).toBe('scheduled');
	});

	it('only lets owners change batches and the calendar', async () => {
		await expect(createBatch(database, instructor, morningInput)).rejects.toBeInstanceOf(
			ForbiddenError
		);
		await expect(
			addCalendarException(database, instructor, {
				date: '2026-11-09',
				batchId: null,
				kind: 'holiday',
				reason: 'Diwali'
			})
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('schedule service: timetable history', () => {
	const change = (batchId: string, effectiveFrom: string) => ({
		batchId,
		effectiveFrom,
		weekdays: [1, 2, 3],
		startTime: '07:00',
		endTime: '08:00'
	});

	it('refuses a timing change dated before today, so past classes keep their timings', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await expect(
			setBatchSchedule(database, owner, change(id, '2026-05-01'), '2026-06-01')
		).rejects.toEqual(new RuleError('schedule_date_in_past', 'effectiveFrom'));
		expect((await classesOn(database.db, '2026-05-04'))[0].startTime).toBe('05:45');
	});

	it('refuses to rewrite a timetable that has already started today', async () => {
		const { id } = await createBatch(database, owner, {
			...morningInput,
			activeFrom: '2026-06-01'
		});
		await expect(
			setBatchSchedule(database, owner, change(id, '2026-06-01'), '2026-06-01')
		).rejects.toEqual(new RuleError('schedule_date_in_past', 'effectiveFrom'));
	});

	it('refuses a timing change for a batch that does not exist', async () => {
		await expect(
			setBatchSchedule(database, owner, change(crypto.randomUUID(), '2026-07-01'), '2026-06-01')
		).rejects.toEqual(new RuleError('not_found'));
	});

	it('records the reason for a timing change', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await setBatchSchedule(
			database,
			owner,
			{ ...change(id, '2026-07-01'), reason: 'Summer timings' },
			'2026-06-01'
		);
		const [event] = await database.db
			.select()
			.from(auditEvent)
			.where(eq(auditEvent.action, 'batch.schedule'));
		expect(event.reason).toBe('Summer timings');
	});
});
