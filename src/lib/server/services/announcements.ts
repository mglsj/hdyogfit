import { and, desc, eq, gte, isNull, lte, or } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { announcement } from '../db/schema';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { authorize, RuleError } from './errors';

export type AnnouncementInput = {
	title: string;
	body: string | null;
	startsOn: StudioDate;
	endsOn: StudioDate | null;
};

/** Owners post a notice that everyone sees on Home between its dates. */
export async function addAnnouncement(database: Database, actor: Actor, input: AnnouncementInput) {
	authorize(actor, 'schedule.manage');
	const title = input.title.trim();
	if (!title) throw new RuleError('title_required', 'title');
	if (input.endsOn && input.endsOn < input.startsOn)
		throw new RuleError('end_before_start', 'endsOn');
	return database.transaction(async (tx) => {
		const [created] = await tx
			.insert(announcement)
			.values({
				title,
				body: input.body?.trim() || null,
				startsOn: input.startsOn,
				endsOn: input.endsOn,
				createdBy: actor.userId
			})
			.returning();
		await audit(tx, actor, {
			action: 'announcement.add',
			entity: 'announcement',
			entityId: created.id,
			data: input
		});
		return created;
	});
}

export async function removeAnnouncement(database: Database, actor: Actor, id: string) {
	authorize(actor, 'schedule.manage');
	await database.transaction(async (tx) => {
		const [removed] = await tx.delete(announcement).where(eq(announcement.id, id)).returning();
		await audit(tx, actor, {
			action: 'announcement.remove',
			entity: 'announcement',
			entityId: id,
			data: removed ?? null
		});
	});
}

/** Every notice, newest first, for the owners' list. */
export async function listAnnouncements(db: Db, actor: Actor) {
	authorize(actor, 'schedule.manage');
	return db.select().from(announcement).orderBy(desc(announcement.startsOn));
}

/** Notices showing today, for anyone signed in. */
export async function activeAnnouncements(db: Db, today: StudioDate) {
	return db
		.select({
			id: announcement.id,
			title: announcement.title,
			body: announcement.body,
			startsOn: announcement.startsOn,
			endsOn: announcement.endsOn
		})
		.from(announcement)
		.where(
			and(
				lte(announcement.startsOn, today),
				or(isNull(announcement.endsOn), gte(announcement.endsOn, today))
			)
		)
		.orderBy(desc(announcement.startsOn));
}
