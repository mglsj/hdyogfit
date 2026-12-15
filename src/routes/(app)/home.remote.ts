import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import { moneyDashboard, studioOverview } from '#lib/server/services/dashboard.ts';
import { listMembers } from '#lib/server/services/members.ts';
import { studioToday } from '#lib/domain/calendar.ts';

export const getHome = query(async () => {
	const actor = requireActor();
	const today = studioToday();
	if (actor.role === 'client') {
		return { kind: 'client' as const, today, members: await listMembers(db, actor, {}) };
	}
	return { kind: 'staff' as const, today, ...(await studioOverview(db, actor, today)) };
});

export const getMoneyDashboard = query(() =>
	guardCall(() => moneyDashboard(db, requireActor(), studioToday()))
);
