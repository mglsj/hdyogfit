import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import {
	applyMarks,
	assertQueueUser,
	classesWithMarking,
	closeSession,
	findVisitors,
	openRoster,
	pastRoster
} from '#lib/server/services/attendance.ts';
import { can } from '#lib/domain/permissions.ts';
import { studioToday } from '#lib/domain/calendar.ts';

const uuid = v.pipe(v.string(), v.uuid());
const date = v.pipe(v.string(), v.isoDate());

/** The classes this person may see: today's to mark, or an earlier day's. */
export const getTodayClasses = query(v.optional(date), async (asked) => {
	const actor = requireActor();
	const today = studioToday();
	if (asked && asked > today) error(403);
	const day = asked ?? today;
	const classes = (await classesWithMarking(db, day)).filter((c) =>
		can(actor, 'attendance.mark', undefined, c.batchId, day)
	);
	return { today, day, classes };
});

/** The roster for one batch today (or another date for owners correcting records). */
export const getRoster = query(
	v.object({ batchId: uuid, date: v.optional(date) }),
	async ({ batchId, date }) => {
		const actor = requireActor();
		const today = studioToday();
		// Teachers take today's attendance; other days are for owners correcting records.
		if (date && (date > today || (date !== today && actor.role !== 'owner'))) error(403);
		const day = date ?? today;
		return guardCall(() => openRoster(database, actor, batchId, day));
	}
);

/** An earlier class of a teacher's own batch, to look at only. */
export const getPastRoster = query(v.object({ batchId: uuid, date }), ({ batchId, date }) =>
	guardCall(() => pastRoster(db, requireActor(), batchId, date))
);

/**
 * Sends queued marks from a device. Each comes back with its own result, so the device
 * can drop what was applied and keep showing what needs review.
 */
export const syncMarks = command(
	v.object({
		date,
		userId: v.optional(uuid),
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
	async ({ date, ops, userId }) => {
		const actor = requireActor();
		assertQueueUser(actor, userId);
		return applyMarks(database, actor, date, ops);
	}
);

export const closeClass = command(
	v.union([uuid, v.object({ sessionId: uuid, userId: v.optional(uuid) })]),
	async (input) => {
		const actor = requireActor();
		const { sessionId, userId } = typeof input === 'string' ? { sessionId: input } : input;
		assertQueueUser(actor, userId);
		await guardCall(() => closeSession(database, actor, sessionId));
	}
);

export const searchVisitors = query(
	v.object({ sessionId: uuid, search: v.string() }),
	async ({ sessionId, search }) => {
		const actor = requireActor();
		return guardCall(() => findVisitors(db, actor, sessionId, search));
	}
);
