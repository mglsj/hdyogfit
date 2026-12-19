import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import { moneyDashboard, studioOverview } from '#lib/server/services/dashboard.ts';
import { activeAnnouncements } from '#lib/server/services/announcements.ts';
import { studioToday } from '#lib/domain/calendar.ts';

export const getHome = query(async () => {
	const actor = requireActor();
	const today = studioToday();
	if (actor.role === 'client') {
		return { kind: 'client' as const, today };
	}
	const [notices, overview] = await Promise.all([
		activeAnnouncements(db, today),
		studioOverview(db, actor, today)
	]);
	return { kind: 'staff' as const, today, notices, ...overview };
});

export const getMoneyDashboard = query(() =>
	guardCall(() => moneyDashboard(db, requireActor(), studioToday()))
);
