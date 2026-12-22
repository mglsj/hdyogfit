import { studioDetails } from '#lib/server/services/studio.ts';
import * as v from 'valibot';
import { error, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guard, guardCall, requireActor } from '#lib/server/guard.ts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { userProfile } from '#lib/server/db/schema.ts';
import { authorize } from '#lib/server/services/errors.ts';
import {
	addCalendarException,
	plannedClasses,
	createBatch,
	getBatch,
	listBatches,
	listCalendarExceptions,
	moveClass,
	removeCalendarException,
	setBatchSchedule,
	updateBatch
} from '#lib/server/services/schedule.ts';
import { ELIGIBILITIES, studioToday } from '#lib/domain/calendar.ts';
import { addDays } from '#lib/format.ts';

const uuid = v.pipe(v.string(), v.uuid());
const time = v.pipe(v.string(), v.regex(/^\d\d:\d\d$/));
const date = v.pipe(v.string(), v.isoDate());
const weekdays = v.optional(
	v.array(v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1), v.maxValue(7))),
	[]
);
const capacity = v.pipe(
	v.optional(v.string(), ''),
	v.transform((s) => (s.trim() ? Number(s) : null)),
	v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)))
);
const eligibility = v.picklist(ELIGIBILITIES);

/** The signed-in actor, if they may change batches and the calendar. */
function requireScheduleManager() {
	const actor = requireActor();
	return guard(() => {
		authorize(actor, 'schedule.manage');
		return actor;
	});
}

/** People who can be assigned to teach a batch. */
function teachers() {
	return db
		.select({ userId: userProfile.userId, displayName: userProfile.displayName })
		.from(userProfile)
		.where(and(eq(userProfile.active, true), inArray(userProfile.role, ['owner', 'instructor'])))
		.orderBy(asc(userProfile.role), asc(sql`lower(${userProfile.displayName})`));
}

export const getBatches = query(async () => {
	await requireScheduleManager();
	const [batches, staff] = await Promise.all([listBatches(db), teachers()]);
	return { today: studioToday(), batches, teachers: staff };
});

export const getBatchDetail = query(uuid, async (id) => {
	await requireScheduleManager();
	const [found, staff] = await Promise.all([getBatch(db, id), teachers()]);
	if (!found) error(404);
	return { today: studioToday(), batch: found, teachers: staff };
});

export const addBatch = form(
	v.object({
		name: v.pipe(v.string(), v.trim(), v.nonEmpty()),
		capacity,
		eligibility,
		activeFrom: date,
		weekdays,
		startTime: time,
		endTime: time,
		instructorUserId: v.optional(v.string(), '')
	}),
	async (data, issue) => {
		const actor = await requireScheduleManager();
		await guard(
			() =>
				createBatch(database, actor, { ...data, instructorUserId: data.instructorUserId || null }),
			issue
		);
		redirect(303, '/more/batches');
	}
);

export const editBatch = form(
	v.object({
		id: uuid,
		name: v.pipe(v.string(), v.trim(), v.nonEmpty()),
		capacity,
		eligibility,
		instructorUserId: v.optional(v.string(), ''),
		activeUntil: v.optional(v.string(), '')
	}),
	async ({ id, ...data }, issue) => {
		const actor = await requireScheduleManager();
		await guard(
			() =>
				updateBatch(database, actor, id, {
					...data,
					instructorUserId: data.instructorUserId || null,
					activeUntil: data.activeUntil || null
				}),
			issue
		);
		redirect(303, '/more/batches');
	}
);

export const changeTiming = form(
	v.object({
		batchId: uuid,
		effectiveFrom: date,
		weekdays,
		startTime: time,
		endTime: time,
		reason: v.optional(v.string(), '')
	}),
	async (data, issue) => {
		const actor = await requireScheduleManager();
		await guard(() => setBatchSchedule(database, actor, data, studioToday()), issue);
		redirect(303, '/more/batches');
	}
);

export const getCalendar = query(async () => {
	await requireScheduleManager();
	const today = studioToday();
	const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
	const [exceptions, batches, studio] = await Promise.all([
		listCalendarExceptions(db, today, addDays(today, 365)),
		listBatches(db),
		studioDetails(db)
	]);
	const classes = plannedClasses(week, batches, exceptions);
	return {
		studioName: studio.name || 'Heeradhan YogFit',
		today,
		exceptions,
		week: week.map((d) => ({ date: d, classes: classes.get(d) ?? [] })),
		batches: batches.map((b) => ({ id: b.id, name: b.name }))
	};
});

export const addException = form(
	v.object({
		kind: v.picklist(['holiday', 'cancelled', 'moved', 'rescheduled', 'special']),
		date,
		/** The new day of a moved class. */
		toDate: v.optional(v.union([v.literal(''), date]), ''),
		batchId: v.optional(v.string(), ''),
		startTime: v.optional(v.string(), ''),
		endTime: v.optional(v.string(), ''),
		reason: v.optional(v.string(), '')
	}),
	async (data, issue) => {
		const actor = await requireScheduleManager();
		const { kind, toDate } = data;
		const change = {
			date: data.date,
			batchId: kind === 'holiday' ? null : data.batchId || null,
			startTime: data.startTime || null,
			endTime: data.endTime || null,
			reason: data.reason
		};
		await guard(
			() =>
				kind === 'moved'
					? moveClass(database, actor, { ...change, toDate: toDate || null })
					: addCalendarException(database, actor, { ...change, kind }),
			issue
		);
		redirect(303, '/more/calendar');
	}
);

export const deleteException = command(uuid, async (id) => {
	const actor = await requireScheduleManager();
	await guardCall(() => removeCalendarException(database, actor, id));
	void getCalendar().refresh();
});
