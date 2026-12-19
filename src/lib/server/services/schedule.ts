import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { batch, batchSchedule, calendarException } from '../db/schema';
import {
	sessionsOn,
	type BatchPlan,
	type PlannedSession,
	type StudioDate
} from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { authorize, RuleError } from './errors';

export type { Eligibility } from '#lib/domain/calendar.ts';
import type { Eligibility } from '#lib/domain/calendar.ts';

export type BatchInput = {
	name: string;
	capacity: number | null;
	eligibility: Eligibility;
	activeFrom: StudioDate;
	weekdays: number[];
	startTime: string;
	endTime: string;
	instructorUserId: string | null;
};

export type ScheduleInput = {
	batchId: string;
	effectiveFrom: StudioDate;
	weekdays: number[];
	startTime: string;
	endTime: string;
};

export type ExceptionInput = {
	date: StudioDate;
	batchId: string | null;
	kind: 'holiday' | 'cancelled' | 'rescheduled' | 'special';
	startTime?: string | null;
	endTime?: string | null;
	reason: string | null;
};

function checkTimes(startTime: string, endTime: string, weekdays?: number[]) {
	if (!(startTime < endTime)) throw new RuleError('end_before_start', 'endTime');
	if (weekdays && weekdays.length === 0) throw new RuleError('no_weekdays', 'weekdays');
}

export async function listBatches(db: Db) {
	return db.query.batch.findMany({
		orderBy: [asc(batch.sort), asc(batch.createdAt)],
		with: { schedules: { orderBy: [asc(batchSchedule.effectiveFrom)] } }
	});
}

export async function getBatch(db: Db, id: string) {
	return db.query.batch.findFirst({
		where: eq(batch.id, id),
		with: { schedules: { orderBy: [asc(batchSchedule.effectiveFrom)] } }
	});
}

export async function createBatch(database: Database, actor: Actor, input: BatchInput) {
	authorize(actor, 'schedule.manage');
	checkTimes(input.startTime, input.endTime, input.weekdays);
	return database.transaction(async (tx) => {
		const [created] = await tx
			.insert(batch)
			.values({
				name: input.name.trim(),
				capacity: input.capacity,
				eligibility: input.eligibility,
				activeFrom: input.activeFrom,
				instructorUserId: input.instructorUserId
			})
			.returning({ id: batch.id });
		await tx.insert(batchSchedule).values({
			batchId: created.id,
			effectiveFrom: input.activeFrom,
			weekdays: input.weekdays,
			startTime: input.startTime,
			endTime: input.endTime,
			createdBy: actor.userId
		});
		await audit(tx, actor, {
			action: 'batch.create',
			entity: 'batch',
			entityId: created.id,
			data: input
		});
		return created;
	});
}

export async function updateBatch(
	database: Database,
	actor: Actor,
	id: string,
	input: Pick<BatchInput, 'name' | 'capacity' | 'eligibility' | 'instructorUserId'> & {
		activeUntil: StudioDate | null;
	}
) {
	authorize(actor, 'schedule.manage');
	await database.transaction(async (tx) => {
		await tx
			.update(batch)
			.set({
				name: input.name.trim(),
				capacity: input.capacity,
				eligibility: input.eligibility,
				instructorUserId: input.instructorUserId,
				activeUntil: input.activeUntil
			})
			.where(eq(batch.id, id));
		await audit(tx, actor, { action: 'batch.update', entity: 'batch', entityId: id, data: input });
	});
}

/**
 * Adds a new timetable version from a date. Timetables that already applied are history
 * (attendance will hang off them), so a change can only start today or later, and a
 * version that has already started can't be rewritten.
 */
export async function setBatchSchedule(
	database: Database,
	actor: Actor,
	input: ScheduleInput & { reason?: string | null },
	today: StudioDate
) {
	authorize(actor, 'schedule.manage');
	checkTimes(input.startTime, input.endTime, input.weekdays);
	if (input.effectiveFrom < today) throw new RuleError('schedule_date_in_past', 'effectiveFrom');
	await database.transaction(async (tx) => {
		const [found] = await tx
			.select({ id: batch.id })
			.from(batch)
			.where(eq(batch.id, input.batchId));
		if (!found) throw new RuleError('not_found');
		const [started] = await tx
			.select({ id: batchSchedule.id })
			.from(batchSchedule)
			.where(
				and(
					eq(batchSchedule.batchId, input.batchId),
					eq(batchSchedule.effectiveFrom, input.effectiveFrom)
				)
			);
		if (started && input.effectiveFrom <= today) {
			throw new RuleError('schedule_date_in_past', 'effectiveFrom');
		}

		const values = {
			weekdays: input.weekdays,
			startTime: input.startTime,
			endTime: input.endTime,
			createdBy: actor.userId
		};
		await tx
			.insert(batchSchedule)
			.values({ batchId: input.batchId, effectiveFrom: input.effectiveFrom, ...values })
			.onConflictDoUpdate({
				target: [batchSchedule.batchId, batchSchedule.effectiveFrom],
				set: values
			});
		const { reason, ...data } = input;
		await audit(tx, actor, {
			action: 'batch.schedule',
			entity: 'batch',
			entityId: input.batchId,
			reason: reason?.trim() || null,
			data
		});
	});
}

export async function addCalendarException(
	database: Database,
	actor: Actor,
	input: ExceptionInput
) {
	authorize(actor, 'schedule.manage');
	const needsTimes = input.kind === 'rescheduled' || input.kind === 'special';
	if (needsTimes) {
		if (!input.startTime || !input.endTime) throw new RuleError('times_required', 'startTime');
		checkTimes(input.startTime, input.endTime);
	}
	if ((input.kind === 'rescheduled' || input.kind === 'special') && !input.batchId) {
		throw new RuleError('batch_required', 'batchId');
	}
	return database.transaction(async (tx) => {
		const [created] = await tx
			.insert(calendarException)
			.values({
				date: input.date,
				batchId: input.batchId,
				kind: input.kind,
				startTime: needsTimes ? input.startTime : null,
				endTime: needsTimes ? input.endTime : null,
				reason: input.reason?.trim() || null,
				createdBy: actor.userId
			})
			.returning({ id: calendarException.id });
		await audit(tx, actor, {
			action: 'calendar.add',
			entity: 'calendar_exception',
			entityId: created.id,
			data: input
		});
		return created;
	});
}

export async function removeCalendarException(database: Database, actor: Actor, id: string) {
	authorize(actor, 'schedule.manage');
	await database.transaction(async (tx) => {
		// Keep what was removed in the log, so a cancelled holiday can be explained later.
		const [removed] = await tx
			.delete(calendarException)
			.where(eq(calendarException.id, id))
			.returning();
		await audit(tx, actor, {
			action: 'calendar.remove',
			entity: 'calendar_exception',
			entityId: id,
			data: removed ?? null
		});
	});
}

export async function listCalendarExceptions(db: Db, from: StudioDate, to: StudioDate) {
	return db
		.select()
		.from(calendarException)
		.where(and(gte(calendarException.date, from), lte(calendarException.date, to)))
		.orderBy(asc(calendarException.date));
}

export type StudioClass = PlannedSession & {
	batchName: string;
	capacity: number | null;
	eligibility: Eligibility;
	instructorUserId: string | null;
};

/** Every class on each of the given dates, including cancelled ones with their reason. */
export async function classesOnDates(
	db: Db,
	dates: StudioDate[]
): Promise<Map<StudioDate, StudioClass[]>> {
	const [batches, exceptions] = await Promise.all([
		listBatches(db),
		dates.length
			? db.select().from(calendarException).where(inArray(calendarException.date, dates))
			: []
	]);

	return plannedClasses(dates, batches, exceptions);
}

export function plannedClasses(
	dates: StudioDate[],
	batches: Awaited<ReturnType<typeof listBatches>>,
	exceptions: Awaited<ReturnType<typeof listCalendarExceptions>>
) {
	const plans: BatchPlan[] = batches.map((b) => ({
		id: b.id,
		activeFrom: b.activeFrom,
		activeUntil: b.activeUntil,
		schedules: b.schedules
	}));
	const byId = new Map(batches.map((b) => [b.id, b]));
	const result = new Map<StudioDate, StudioClass[]>();
	for (const date of dates) {
		result.set(
			date,
			sessionsOn(date, plans, exceptions).map((s) => {
				const b = byId.get(s.batchId)!;
				return {
					...s,
					batchName: b.name,
					capacity: b.capacity,
					eligibility: b.eligibility,
					instructorUserId: b.instructorUserId
				};
			})
		);
	}
	return result;
}

export async function classesOn(db: Db, date: StudioDate): Promise<StudioClass[]> {
	return (await classesOnDates(db, [date])).get(date) ?? [];
}

/** Batch ids an instructor teaches. */
export async function batchIdsForInstructor(db: Db, userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: batch.id })
		.from(batch)
		.where(eq(batch.instructorUserId, userId));
	return rows.map((r) => r.id);
}
