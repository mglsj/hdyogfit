import * as v from 'valibot';
import { command, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import {
	classTeachersOn,
	markClassTeacher,
	teacherMonth,
	teacherPay
} from '#lib/server/services/teachers.ts';

const uuid = v.pipe(v.string(), v.uuid());
const date = v.pipe(v.string(), v.isoDate());
const month = v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/));

/** For owners: each class of a day with its teacher, and who could stand in. */
export const getClassTeachers = query(date, (day) =>
	guardCall(() => classTeachersOn(db, requireActor(), day))
);

export const setClassTeacher = command(
	v.object({
		batchId: uuid,
		date,
		status: v.nullable(v.picklist(['present', 'absent'])),
		standInUserId: v.optional(v.nullable(uuid))
	}),
	async (input) => {
		await guardCall(() => markClassTeacher(database, requireActor(), input));
		await getClassTeachers(input.date).refresh();
	}
);

export const getTeacherMonth = query(v.object({ userId: uuid, month }), (input) =>
	guardCall(() => teacherMonth(db, requireActor(), input.userId, input.month))
);

export const getTeacherPay = query(uuid, (userId) =>
	guardCall(() => teacherPay(db, requireActor(), userId))
);
