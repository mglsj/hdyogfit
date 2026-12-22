import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { attendance, batch, calendarException } from '../db/schema';
import { addDays } from '#lib/format.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import { monthOf } from '#lib/domain/ledger.ts';
import { categoryReviewDue, daysUntilBirthday } from '#lib/domain/members.ts';
import { can, type Actor } from '#lib/domain/permissions.ts';
import { classesWithMarking } from './attendance';
import { upcomingRenewals } from './attention';
import { authorize } from './errors';
import { moneySummary } from './finance';
import { membersForHome } from './members';
import { cashByMonth } from './reports';

/** A month or more without coming, then back this week. */
const AWAY_DAYS = 30;
const WEEK = 7;
const TREND_MONTHS = 6;
const RENEWAL_PLANNING_DAYS = 30;

/**
 * Today's classes, upcoming birthdays, newcomers, people coming back after a break,
 * calendar changes in the coming week and category reviews, for staff.
 */
export async function studioOverview(db: Db, actor: Actor, today: StudioDate) {
	const weekAgo = addDays(today, -WEEK);
	const weekAhead = addDays(today, WEEK);
	const [classes, active, changes] = await Promise.all([
		classesWithMarking(db, today),
		membersForHome(db, actor),
		db
			.select({
				id: calendarException.id,
				date: calendarException.date,
				kind: calendarException.kind,
				batchId: calendarException.batchId,
				batchName: batch.name,
				startTime: calendarException.startTime,
				endTime: calendarException.endTime,
				otherDate: calendarException.otherDate,
				reason: calendarException.reason
			})
			.from(calendarException)
			.leftJoin(batch, eq(batch.id, calendarException.batchId))
			.where(and(gte(calendarException.date, today), lte(calendarException.date, weekAhead)))
			.orderBy(asc(calendarException.date))
	]);
	const sees = (batchId: string | null) =>
		actor.role === 'owner' || batchId === null || actor.batchIds.includes(batchId);
	const visibleClasses = classes.filter((c) =>
		can(actor, 'attendance.mark', undefined, c.batchId, today)
	);
	const monthAgo = addDays(today, -30);

	// For each person who came this week: their first visit this week and the visit before it.
	const ids = active.map((m) => m.id);
	const visits = ids.length
		? await db
				.select({
					memberId: attendance.memberId,
					backOn: sql<string>`min(${attendance.date}) filter (where ${attendance.date} > ${weekAgo})`,
					lastBefore: sql<
						string | null
					>`max(${attendance.date}) filter (where ${attendance.date} <= ${weekAgo})`
				})
				.from(attendance)
				.where(
					and(
						inArray(attendance.memberId, ids),
						eq(attendance.status, 'present'),
						lte(attendance.date, today)
					)
				)
				.groupBy(attendance.memberId)
		: [];
	const visitOf = new Map(visits.map((v) => [v.memberId, v]));

	// Teachers get this too, so it holds only what the page shows, never the whole record.
	const card = (m: (typeof active)[number]) => ({
		id: m.id,
		fullName: m.fullName,
		category: m.category,
		gender: m.gender,
		status: m.status
	});

	return {
		classes: visibleClasses.map((c) => ({
			...c,
			// Standing in for another teacher shows the class, not who belongs to it.
			memberCount: sees(c.batchId)
				? active.filter((m) => m.batchId === c.batchId).length
				: undefined
		})),
		birthdays: active
			.filter((m) => m.dateOfBirth)
			.map((m) => ({
				...card(m),
				/** Month and day only: "06-17". */
				birthday: m.dateOfBirth!.slice(5),
				inDays: daysUntilBirthday(m.dateOfBirth!, today)
			}))
			.filter((m) => m.inDays <= WEEK)
			.sort((a, b) => a.inDays - b.inDays),
		newMembers: active
			.filter((m) => m.joinedOn >= monthAgo)
			.map((m) => ({ ...card(m), joinedOn: m.joinedOn })),
		returning: active.flatMap((m) => {
			const v = visitOf.get(m.id);
			if (!v?.backOn || !v.lastBefore) return [];
			if (v.lastBefore > addDays(v.backOn, -AWAY_DAYS)) return [];
			return [{ ...card(m), backOn: v.backOn, lastBefore: v.lastBefore }];
		}),
		calendarChanges: changes.filter((c) => sees(c.batchId)),
		// Changing someone's category is the owners' job.
		categoryReview:
			actor.role === 'owner'
				? active
						.filter((m) => categoryReviewDue(m, today))
						.map((m) => ({ ...card(m), batchName: m.batchName }))
				: []
	};
}

/**
 * The owners' money view: this month's collections by method, expenses, operating cash
 * surplus, capital put in, what is owed, monthly renewals coming up and a six-month trend.
 */
export async function moneyDashboard(db: Db, actor: Actor, today: StudioDate) {
	authorize(actor, 'billing.manage');
	const month = monthOf(today);
	const months = Array.from({ length: TREND_MONTHS }, (_, i) => {
		const [y, m] = month.split('-').map(Number);
		const d = new Date(Date.UTC(y, m - TREND_MONTHS + i, 1));
		return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
	});
	const nextMonth = addDays(`${month}-28`, 4).slice(0, 7) + '-01';
	const [summary, trend, renewals] = await Promise.all([
		moneySummary(db, actor, `${month}-01`, nextMonth),
		cashByMonth(db, months),
		upcomingRenewals(db, today, RENEWAL_PLANNING_DAYS)
	]);
	// The last trend month is this month: the same figures as the monthly ledger.
	const ledger = trend.at(-1)!;
	return {
		month: {
			month,
			collectedCash: summary.collectedCash,
			collectedUpi: summary.collectedUpi,
			collected: summary.collected,
			expenses: summary.expenses,
			refunds: ledger.refunds,
			surplus: ledger.surplus,
			invested: summary.owners.reduce((s, o) => s + o.invested, 0),
			withdrawn: summary.owners.reduce((s, o) => s + o.withdrawn, 0),
			dues: summary.dues,
			credit: summary.credit
		},
		trend,
		renewals
	};
}
