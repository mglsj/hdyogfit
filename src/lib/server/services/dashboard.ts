import type { Db } from '../db/client';
import { addDays } from '#lib/format.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import { categoryReviewDue, daysUntilBirthday } from '#lib/domain/members.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { listMembers } from './members';
import { classesOn } from './schedule';

/** Today's classes, upcoming birthdays, newcomers and category reviews for staff. */
export async function studioOverview(db: Db, actor: Actor, today: StudioDate) {
	const [classes, members] = await Promise.all([classesOn(db, today), listMembers(db, actor, {})]);
	const active = members.filter((m) => m.status === 'active');
	const visibleClasses =
		actor.role === 'owner' ? classes : classes.filter((c) => actor.batchIds.includes(c.batchId));
	const monthAgo = addDays(today, -30);

	return {
		classes: visibleClasses.map((c) => ({
			...c,
			memberCount: active.filter((m) => m.batchId === c.batchId).length
		})),
		birthdays: active
			.filter((m) => m.dateOfBirth)
			.map((m) => ({ ...m, inDays: daysUntilBirthday(m.dateOfBirth!, today) }))
			.filter((m) => m.inDays <= 7)
			.sort((a, b) => a.inDays - b.inDays),
		newMembers: active.filter((m) => m.joinedOn >= monthAgo),
		categoryReview: active.filter((m) => categoryReviewDue(m, today))
	};
}
