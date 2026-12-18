import { query } from '$app/server';
import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { can } from '#lib/domain/permissions.ts';
import { m } from '#lib/paraglide/messages.js';
import { db } from '#lib/server/db/index.ts';
import { requireActor } from '#lib/server/guard.ts';
import { activityPeople, listActivity } from '#lib/server/services/activity.ts';

function owner() {
	const actor = requireActor();
	if (!can(actor, 'activity.view')) error(403, m.not_allowed());
	return actor;
}

export const getPeople = query(() => activityPeople(db, owner()));
export const getActivity = query(
	v.object({
		who: v.optional(v.pipe(v.string(), v.uuid())),
		area: v.optional(
			v.picklist(['members', 'money', 'attendance', 'schedule', 'access', 'settings'])
		),
		before: v.optional(v.pipe(v.string(), v.isoTimestamp(), v.maxLength(36)))
	}),
	(filters) => listActivity(db, owner(), filters)
);
