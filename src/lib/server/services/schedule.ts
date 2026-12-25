import { and, asc, eq, gte, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	attendance,
	batch,
	batchSchedule,
	calendarException,
	classSession,
	classTeacher
} from '../db/schema';
import { addMonthsAnchored } from '#lib/domain/billing.ts';
import { addDays } from '#lib/format.ts';
import {
	sessionsOn,
	type BatchPlan,
	type PlannedSession,
	type StudioDate,
	studioToday
} from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { authorize, RuleError } from './errors';
import { assertOpen, lockedForSave } from './ledger';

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
	},
	today: StudioDate = studioToday()
) {
	authorize(actor, 'schedule.manage');
	await database.transaction(async (tx) => {
		await lockCalendar(tx, id);
		const [before] = await tx
			.select({ activeUntil: batch.activeUntil })
			.from(batch)
			.where(eq(batch.id, id));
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
		if (before && before.activeUntil !== input.activeUntil) {
			// The days between the old and the new end gain or lose their classes.
			const [end, later] = [before.activeUntil, input.activeUntil].filter((d) => d !== null).sort();
			const from = addDays(end, 1);
			const last = later && later < today ? later : today;
			let day = from;
			do {
				await assertOpen(tx, day);
				day = addMonthsAnchored(`${day.slice(0, 7)}-01`, 1);
			} while (day <= last);
			await reconcileFrom(tx, id, from);
		}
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
		await lockCalendar(tx, input.batchId);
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
		await assertOpen(tx, input.effectiveFrom);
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
		await reconcileFrom(tx, input.batchId, input.effectiveFrom);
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
		await lockCalendar(tx, input.batchId);
		// Which classes were held decides absences and teachers' days, settled in a locked month.
		await assertOpen(tx, input.date);
		if (input.kind === 'special') {
			// The timetable ignores an extra class on a day the batch has its usual one, even if
			// that was cancelled.
			const planned = await classesOn(tx, input.date);
			if (planned.some((c) => c.batchId === input.batchId)) {
				throw new RuleError('extra_day_taken', 'date');
			}
			if (input.batchId) await forgetTeacher(tx, input.batchId, input.date);
		}
		// It would be silently ignored: a class moved here is still held, and one moved away isn't.
		const [moved] = await tx
			.select({ id: calendarException.id })
			.from(calendarException)
			.where(
				and(
					eq(calendarException.date, input.date),
					isNotNull(calendarException.otherDate),
					input.batchId
						? eq(calendarException.batchId, input.batchId)
						: eq(calendarException.kind, 'special')
				)
			)
			.limit(1);
		if (moved) throw new RuleError('class_moved_here', 'date');
		// The app shows the day as it is; Claude must be told when its change would do nothing.
		if (actor.via && !(await changesTheDay(tx, input))) throw new RuleError('calendar_no_effect');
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
		await reconcileDay(tx, input.batchId, input.date);
		await audit(tx, actor, {
			action: 'calendar.add',
			entity: 'calendar_exception',
			entityId: created.id,
			data: input
		});
		return created;
	});
}

/** Whether the timetable would follow this change, given what is already on that day. */
async function changesTheDay(tx: Db, { kind, batchId, date }: ExceptionInput) {
	// Only a holiday can be for the whole studio, and it may fall on a day with no classes.
	if (!batchId) return kind === 'holiday';
	// One that was held and finished stays as it was (see classesWithMarking).
	const [held] = await tx
		.select({ id: classSession.id })
		.from(classSession)
		.where(
			and(
				eq(classSession.batchId, batchId),
				eq(classSession.date, date),
				eq(classSession.status, 'closed')
			)
		);
	if (held) return false;
	if (kind === 'special') {
		const [found] = await tx.select().from(batch).where(eq(batch.id, batchId));
		if (!found) throw new RuleError('not_found');
		return date >= found.activeFrom && (!found.activeUntil || date <= found.activeUntil);
	}
	const status = (await classesOn(tx, date)).find((c) => c.batchId === batchId)?.status;
	return status === 'scheduled' || (status === 'rescheduled' && kind !== 'rescheduled');
}

/**
 * Keeps a batch's days still while marks are written (`mark`, many at once), or changes them
 * while nobody is marking (`change`), so nobody ends up marked in a class that just moved.
 */
export async function lockTimetable(tx: Db, batchId: string, reason: 'mark' | 'change') {
	const key = sql`hashtext(${'timetable:' + batchId})`;
	await tx.execute(
		reason === 'mark'
			? sql`select pg_advisory_xact_lock_shared(${key})`
			: sql`select pg_advisory_xact_lock(${key})`
	);
}

/** Calendar changes are made one at a time, so two can't each miss the other. */
async function lockCalendar(tx: Db, batchId: string | null) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext('calendar'))`);
	const batches = batchId
		? [{ id: batchId }]
		: await tx.select({ id: batch.id }).from(batch).orderBy(asc(batch.id));
	for (const { id } of batches) await lockTimetable(tx, id, 'change');
}

/**
 * Keeps a class session in step with the calendar: a holiday or cancellation cancels it,
 * lifting one reopens it, and a new time reaches it.
 */
export async function reconcile(
	db: Db,
	session: Pick<
		typeof classSession.$inferSelect,
		'id' | 'batchId' | 'date' | 'status' | 'startTime' | 'endTime'
	>
): Promise<typeof session.status> {
	if (session.status === 'closed') return 'closed';
	const planned = (await classesOn(db, session.date)).find((c) => c.batchId === session.batchId);
	const status = !planned || planned.status === 'cancelled' ? 'cancelled' : 'open';
	// Whether a class was held decides if its absences count, which is settled in a locked month.
	if (status !== session.status && (await lockedForSave(db, session.date))) return session.status;
	const { startTime, endTime } = planned ?? session;
	if (status !== session.status || startTime !== session.startTime || endTime !== session.endTime) {
		// Someone may have finished the class since it was read; that stands.
		const [updated] = await db
			.update(classSession)
			.set({ status, startTime, endTime })
			.where(and(eq(classSession.id, session.id), ne(classSession.status, 'closed')))
			.returning({ id: classSession.id });
		if (!updated) return 'closed';
	}
	return status;
}

/** After a calendar change: classes already opened that day follow it, so absences count rightly. */
async function reconcileDay(tx: Db, batchId: string | null, date: StudioDate) {
	const opened = await tx
		.select()
		.from(classSession)
		.where(
			and(eq(classSession.date, date), batchId ? eq(classSession.batchId, batchId) : undefined)
		);
	for (const session of opened) await reconcile(tx, session);
}

/** After a timetable change: the batch's classes already opened from this day on follow it. */
async function reconcileFrom(tx: Db, batchId: string, from: StudioDate) {
	const opened = await tx
		.select()
		.from(classSession)
		.where(and(eq(classSession.batchId, batchId), gte(classSession.date, from)));
	for (const session of opened) await reconcile(tx, session);
}

/** A new class on a day without one starts with no teacher marked, whatever was there before. */
async function forgetTeacher(tx: Db, batchId: string, date: StudioDate) {
	if ((await classLookup(tx, [date]))(batchId, date) !== 'none') return;
	await tx
		.delete(classTeacher)
		.where(and(eq(classTeacher.batchId, batchId), eq(classTeacher.date, date)));
}

/**
 * Makes sure nothing is recorded for a batch on a day its class moves from or to. Refuses if
 * attendance was taken: the class was finished, or someone is marked present. Ticks that were
 * undone again stay, so a late change from another phone is still noticed, but no longer count.
 */
async function clearDay(tx: Db, batchId: string, date: StudioDate, refusal: RuleError) {
	const [session] = await tx
		.select({ id: classSession.id, status: classSession.status })
		.from(classSession)
		.where(and(eq(classSession.batchId, batchId), eq(classSession.date, date)));
	if (!session) return;
	if (session.status === 'closed') throw refusal;
	const marks = await tx
		.select({ status: attendance.status })
		.from(attendance)
		.where(eq(attendance.sessionId, session.id));
	if (marks.some((mark) => mark.status === 'present')) throw refusal;
	if (marks.length) await assertOpen(tx, date);
	await tx.update(classSession).set({ status: 'cancelled' }).where(eq(classSession.id, session.id));
	// Someone whose own class was finished that day still missed it.
	await tx.execute(sql`
		update attendance a set session_id = own.id, version = a.version + 1, updated_at = now()
		from member m
		join class_session own
			on own.batch_id = m.default_batch_id and own.date = ${date} and own.status = 'closed'
		where a.session_id = ${session.id} and m.id = a.member_id and m.joining_date <= ${date}`);
}

/** Brings back the class on the day it was moved from, unless it is still off for another reason. */
async function reopenDay(tx: Db, batchId: string, date: StudioDate) {
	const planned = (await classesOn(tx, date)).find((c) => c.batchId === batchId);
	if (!planned || planned.status === 'cancelled') return;
	const reopened = await tx
		.update(classSession)
		.set({ status: 'open' })
		.where(
			and(
				eq(classSession.batchId, batchId),
				eq(classSession.date, date),
				eq(classSession.status, 'cancelled')
			)
		)
		.returning({ id: classSession.id });
	if (!reopened.length) return;
	const [mark] = await tx
		.select({ id: attendance.id })
		.from(attendance)
		.where(eq(attendance.sessionId, reopened[0].id))
		.limit(1);
	// Its marks count again, which a locked month doesn't allow.
	if (mark) await assertOpen(tx, date);
}

export type MoveInput = {
	batchId: string | null;
	/** The day the class won't happen. */
	date: StudioDate;
	/** The day it happens instead. */
	toDate: StudioDate | null;
	/** Left out, the class keeps its usual time. */
	startTime?: string | null;
	endTime?: string | null;
	reason: string | null;
};

/** Holds one batch's class on another day: no class on its own day, a class on the new one. */
export async function moveClass(
	database: Database,
	actor: Actor,
	input: MoveInput,
	today: StudioDate = studioToday()
) {
	authorize(actor, 'schedule.manage');
	const { batchId, date, toDate } = input;
	if (!batchId) throw new RuleError('batch_required', 'batchId');
	if (!toDate) throw new RuleError('move_day_required', 'toDate');
	if (toDate === date) throw new RuleError('move_same_day', 'toDate');
	// The calendar lists changes from today on, so an earlier one couldn't be undone.
	if (toDate < today) throw new RuleError('move_past_day', 'toDate');
	if (Boolean(input.startTime) !== Boolean(input.endTime)) {
		throw new RuleError('times_required', input.startTime ? 'endTime' : 'startTime');
	}
	return database.transaction(async (tx) => {
		await lockCalendar(tx, batchId);
		const [found] = await tx.select().from(batch).where(eq(batch.id, batchId));
		if (!found) throw new RuleError('not_found');
		await assertOpen(tx, date);
		await assertOpen(tx, toDate);
		const planned = await classesOnDates(tx, [date, toDate]);
		const own = (day: StudioDate) => planned.get(day)!.find((c) => c.batchId === batchId);
		const old = own(date);
		if (!old || old.status === 'cancelled' || old.status === 'special') {
			throw new RuleError('move_no_class', 'date');
		}
		// Otherwise members would be told of both a new time and a new day.
		if (old.status === 'rescheduled') throw new RuleError('move_new_time', 'date');
		if (own(toDate)) throw new RuleError('move_day_taken', 'toDate');
		const changes = await tx
			.select({ batchId: calendarException.batchId, kind: calendarException.kind })
			.from(calendarException)
			.where(eq(calendarException.date, toDate));
		if (changes.some((c) => c.kind === 'holiday' && !c.batchId)) {
			throw new RuleError('move_to_holiday', 'toDate');
		}
		if (changes.some((c) => c.batchId === batchId)) {
			throw new RuleError('move_day_changed', 'toDate');
		}
		if (toDate < found.activeFrom || (found.activeUntil && toDate > found.activeUntil)) {
			throw new RuleError('move_batch_not_running', 'toDate');
		}
		await clearDay(tx, batchId, date, new RuleError('move_already_marked', 'date'));
		// An extra class may have been held there and then taken off the calendar.
		await clearDay(tx, batchId, toDate, new RuleError('move_day_marked', 'toDate'));

		await forgetTeacher(tx, batchId, toDate);
		const startTime = input.startTime || old.startTime;
		const endTime = input.endTime || old.endTime;
		checkTimes(startTime, endTime);
		const both = { batchId, reason: input.reason?.trim() || null, createdBy: actor.userId };
		const [, created] = await tx
			.insert(calendarException)
			.values([
				{ ...both, date, kind: 'cancelled', otherDate: toDate },
				{ ...both, date: toDate, kind: 'special', otherDate: date, startTime, endTime }
			])
			.returning({ id: calendarException.id });
		await audit(tx, actor, {
			action: 'calendar.move',
			entity: 'calendar_exception',
			entityId: created.id,
			data: { ...input, startTime, endTime }
		});
		return created;
	});
}

/** Undoes a calendar change; for a moved class, on both of its days. */
export async function removeCalendarException(database: Database, actor: Actor, id: string) {
	authorize(actor, 'schedule.manage');
	await database.transaction(async (tx) => {
		const [found] = await tx.select().from(calendarException).where(eq(calendarException.id, id));
		if (!found) throw new RuleError('not_found');
		await lockCalendar(tx, found.batchId);
		await assertOpen(tx, found.date);
		if (found.otherDate) await assertOpen(tx, found.otherDate);
		if (found.otherDate && found.batchId) {
			const newDay = found.kind === 'special' ? found.date : found.otherDate;
			await clearDay(tx, found.batchId, newDay, new RuleError('move_undo_marked'));
		}
		// Keep what was removed in the log, so a cancelled holiday can be explained later.
		const [removed] = await tx
			.delete(calendarException)
			.where(eq(calendarException.id, id))
			.returning();
		if (removed?.otherDate && removed.batchId) {
			await tx
				.delete(calendarException)
				.where(
					and(
						eq(calendarException.batchId, removed.batchId),
						eq(calendarException.date, removed.otherDate),
						eq(calendarException.otherDate, removed.date)
					)
				);
			// The new day too: its timetable may have gained a class of its own since.
			await reopenDay(tx, removed.batchId, removed.date);
			await reopenDay(tx, removed.batchId, removed.otherDate);
		} else if (removed) await reconcileDay(tx, removed.batchId, removed.date);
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

/**
 * Tells whether a batch has a class on any of the given dates: held or to be held ('expected'),
 * cancelled ('closed') or none. A finished class was held, whatever the calendar says since.
 */
export async function classLookup(db: Db, dates: StudioDate[]) {
	if (!dates.length) return () => 'none' as const;
	const [schedule, held] = await Promise.all([
		classesOnDates(db, dates),
		db
			.select({ date: classSession.date, batchId: classSession.batchId })
			.from(classSession)
			.where(and(eq(classSession.status, 'closed'), inArray(classSession.date, dates)))
	]);
	return (batchId: string, date: StudioDate) => {
		if (held.some((s) => s.batchId === batchId && s.date === date)) return 'expected' as const;
		const planned = schedule.get(date)?.find((c) => c.batchId === batchId);
		if (!planned) return 'none' as const;
		return planned.status === 'cancelled' ? ('closed' as const) : ('expected' as const);
	};
}

/** Batch ids an instructor teaches. */
export async function batchIdsForInstructor(db: Db, userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: batch.id })
		.from(batch)
		.where(eq(batch.instructorUserId, userId));
	return rows.map((r) => r.id);
}
