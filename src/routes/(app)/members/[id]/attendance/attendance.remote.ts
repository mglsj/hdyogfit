import * as v from 'valibot';
import { command, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import { attendanceMonth, correctAttendance } from '#lib/server/services/attendance.ts';

const uuid = v.pipe(v.string(), v.uuid());
const month = v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/));
const date = v.pipe(v.string(), v.isoDate());

export const getMemberAttendance = query(v.object({ memberId: uuid, month }), (input) =>
	guardCall(() => attendanceMonth(db, requireActor(), input.memberId, input.month))
);

/** An owner sets what really happened on a past day; the month view refreshes with it. */
export const fixAttendance = command(
	v.object({
		memberId: uuid,
		date,
		batchId: uuid,
		status: v.picklist(['present', 'absent']),
		baseVersion: v.pipe(v.number(), v.integer(), v.minValue(0))
	}),
	async (input) => {
		await guardCall(() => correctAttendance(database, requireActor(), input));
		void getMemberAttendance({ memberId: input.memberId, month: input.date.slice(0, 7) }).refresh();
	}
);
