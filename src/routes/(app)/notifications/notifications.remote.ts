import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requireActor } from '#lib/server/guard.ts';
import { listNotifications, markNotificationsSeen } from '#lib/server/services/notifications.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { can } from '#lib/domain/permissions.ts';

/** What owners should know about now; null for everyone else (they get no bell). */
export const getNotifications = query(async () => {
	const actor = requireActor();
	if (!can(actor, 'billing.manage')) return null;
	return listNotifications(db, actor, studioToday());
});

/**
 * Just the bell's count. The bell is on every page, offline attendance pages included,
 * so names and amounts stay on the notifications page.
 */
export const getUnreadCount = query(async () => {
	const actor = requireActor();
	if (!can(actor, 'billing.manage')) return null;
	return (await listNotifications(db, actor, studioToday())).unread;
});

/** Clears the bell's count for what this person has now seen. */
export const markSeen = command(
	v.pipe(v.array(v.pipe(v.string(), v.maxLength(200))), v.maxLength(500)),
	async (keys) => {
		const actor = requireActor();
		if (!can(actor, 'billing.manage')) return;
		await markNotificationsSeen(db, actor, keys);
		const notifications = await listNotifications(db, actor, studioToday());
		getNotifications().set(notifications);
		getUnreadCount().set(notifications.unread);
	}
);
