import * as v from 'valibot';
import { redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guard, guardCall, requireActor } from '#lib/server/guard.ts';
import {
	addAnnouncement,
	listAnnouncements,
	removeAnnouncement
} from '#lib/server/services/announcements.ts';
import { studioToday } from '#lib/domain/calendar.ts';

const date = v.pipe(v.string(), v.isoDate());

export const getNotices = query(() =>
	guardCall(async () => ({
		today: studioToday(),
		notices: await listAnnouncements(db, requireActor())
	}))
);

export const addNotice = form(
	v.object({
		title: v.pipe(v.string(), v.trim(), v.maxLength(120)),
		body: v.optional(v.pipe(v.string(), v.maxLength(1000)), ''),
		startsOn: date,
		endsOn: v.optional(v.union([v.literal(''), date]), '')
	}),
	async (data, issue) => {
		const actor = requireActor();
		await guard(
			() =>
				addAnnouncement(database, actor, {
					title: data.title,
					body: data.body || null,
					startsOn: data.startsOn,
					endsOn: data.endsOn || null
				}),
			issue
		);
		redirect(303, '/more/notices');
	}
);

export const deleteNotice = command(v.pipe(v.string(), v.uuid()), async (id) => {
	const actor = requireActor();
	await guard(() => removeAnnouncement(database, actor, id));
	void getNotices().refresh();
});
