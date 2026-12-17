import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import {
	applyMarks,
	closeSession,
	findVisitors,
	openRoster
} from '#lib/server/services/attendance.ts';
import { classesOn } from '#lib/server/services/schedule.ts';
import { can } from '#lib/domain/permissions.ts';
import { studioToday } from '#lib/domain/calendar.ts';

const uuid = v.pipe(v.string(), v.uuid());
const date = v.pipe(v.string(), v.isoDate());

/** Today's classes this person may take attendance for. */
export const getTodayClasses = query(async () => {
	const actor = requireActor();
	const today = studioToday();
	const classes = (await classesOn(db, today)).filter((c) =>
		can(actor, 'attendance.mark', undefined, c.batchId)
	);
	return { today, classes };
});

/** The roster for one batch today (or another date for owners correcting records). */
export const getRoster = query(
	v.object({ batchId: uuid, date: v.optional(date) }),
	async ({ batchId, date }) => {
		const actor = requireActor();
		const today = studioToday();
		// Teachers take today's attendance; other days are for owners correcting records.
		if (date && date !== today && actor.role !== 'owner') error(403);
		const day = date ?? today;
		return guardCall(() => openRoster(database, actor, batchId, day));
	}
);

/**
 * Sends queued marks from a device. Each comes back with its own result, so the device
 * can drop what was applied and keep showing what needs review.
 */
export const syncMarks = command(
	v.object({
		date,
		ops: v.pipe(
			v.array(
				v.object({
					opId: uuid,
					sessionId: uuid,
					memberId: uuid,
					intended: v.picklist(['present', 'absent']),
					baseVersion: v.pipe(v.number(), v.integer(), v.minValue(0)),
					correction: v.optional(v.boolean())
				})
			),
			v.maxLength(200)
		)
	}),
	async ({ date, ops }) => {
		const actor = requireActor();
		return applyMarks(database, actor, date, ops);
	}
);

export const closeClass = command(uuid, async (sessionId) => {
	const actor = requireActor();
	await guardCall(() => closeSession(database, actor, sessionId));
});

export const searchVisitors = query(
	v.object({ sessionId: uuid, search: v.string() }),
	async ({ sessionId, search }) => {
		const actor = requireActor();
		return guardCall(() => findVisitors(db, actor, sessionId, search));
	}
);
