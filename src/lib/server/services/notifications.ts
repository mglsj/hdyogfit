import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { notificationSeen } from '../db/schema';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Party } from './ledger';
import type { Actor } from '#lib/domain/permissions.ts';
import { attendanceReviews, upcomingRenewals } from './attention';
import { openRenewalReviews, visitsWithoutPlan } from './billing';
import { authorize } from './errors';
import { partyLabels } from './parties';

/** How soon before a monthly plan runs out the owners hear about it. */
const RENEWAL_NOTICE_DAYS = 5;

type Base = { key: string; href: string };

export type Notification = Base &
	(
		| { kind: 'mark_review'; name: string; date: StudioDate; intended: 'present' | 'absent' }
		| { kind: 'expired_visit'; name: string; date: StudioDate }
		| { kind: 'no_plan'; name: string; date: StudioDate; count: number }
		| { kind: 'due'; name: string; duePaise: number; since: StudioDate }
		| { kind: 'renewal'; name: string; renewsOn: StudioDate }
	);

type DueRow = { party: Party; since: StudioDate; due: number; bills: string };

/** Payers with money still due on bills whose service has started, with the oldest start. */
async function feesDue(db: Db, today: StudioDate) {
	const rows = (await db.execute<DueRow>(sql`
		select party, min(service_from) as since, sum(due)::int as due,
			md5(string_agg(id::text, ',' order by id)) as bills
		from (
			select b.id, b.party, b.service_from,
				coalesce((select sum(c.amount_paise) from charge c where c.bill_id = b.id), 0)
				- coalesce((select sum(a.amount_paise) from allocation a where a.bill_id = b.id), 0) as due
			from bill b
			where b.service_from <= ${today}
		) bills
		where due > 0
		group by party
		order by sum(due) desc, party`)) as { rows: DueRow[] };
	return rows.rows.map((r) => ({ ...r, due: Number(r.due) }));
}

/**
 * What owners should know about now, worked out from current data: marks and visits that
 * wait for a decision, fees due and monthly plans about to run out. Each has a key that
 * changes when the news does (a new amount due), so it shows as unread again.
 */
export async function listNotifications(db: Db, actor: Actor, today: StudioDate) {
	authorize(actor, 'billing.manage');
	const [marks, visits, planless, dues, renewals] = await Promise.all([
		attendanceReviews(db, actor),
		openRenewalReviews(db, actor),
		visitsWithoutPlan(db, actor),
		feesDue(db, today),
		upcomingRenewals(db, today, RENEWAL_NOTICE_DAYS)
	]);
	const labels = await partyLabels(
		db,
		dues.map((d) => d.party)
	);

	const all: Notification[] = [
		...marks.map((r) => ({
			kind: 'mark_review' as const,
			key: `mark:${r.id}`,
			href: '/?view=studio',
			name: r.fullName,
			date: r.date,
			intended: r.intended
		})),
		...visits.map((r) => ({
			kind: 'expired_visit' as const,
			key: `expired:${r.id}`,
			href: '/?view=studio',
			name: r.fullName,
			date: r.date
		})),
		...planless.map((r) => ({
			kind: 'no_plan' as const,
			// One notice per person until it's sorted out, not one for every class they come to.
			key: `no_plan:${r.memberId}:${r.dates[0]}`,
			href: `/members/${r.memberId}/plan`,
			name: r.fullName,
			date: r.dates[0],
			count: r.dates.length
		})),
		...dues.map((d) => ({
			kind: 'due' as const,
			// Which bills are open, not just how much: next month's same fee is new news.
			key: `due:${d.party}:${d.bills}:${d.due}`,
			href: `/finance/payer/${encodeURIComponent(d.party)}`,
			name: labels.get(d.party)?.name ?? d.party,
			duePaise: d.due,
			since: d.since
		})),
		...renewals.map((r) => ({
			kind: 'renewal' as const,
			// Partners on one plan share it, so each person gets their own key.
			key: `renewal:${r.membershipId}:${r.id}:${r.renewsOn}`,
			href: `/members/${r.id}`,
			name: r.fullName,
			renewsOn: r.renewsOn
		}))
	];

	const seen = all.length
		? await db
				.select({ key: notificationSeen.key })
				.from(notificationSeen)
				.where(
					and(
						eq(notificationSeen.userId, actor.userId),
						inArray(
							notificationSeen.key,
							all.map((n) => n.key)
						)
					)
				)
		: [];
	const seenKeys = new Set(seen.map((s) => s.key));
	const items = all.map((n) => ({ ...n, seen: seenKeys.has(n.key) }));
	return { items, unread: items.filter((n) => !n.seen).length };
}

/** Notes that this person has seen these notifications. */
export async function markNotificationsSeen(db: Db, actor: Actor, keys: string[]) {
	authorize(actor, 'billing.manage');
	if (!keys.length) return;
	await db
		.insert(notificationSeen)
		.values(keys.map((key) => ({ userId: actor.userId, key })))
		.onConflictDoNothing();
}
