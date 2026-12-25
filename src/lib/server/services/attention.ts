import { and, asc, desc, eq, gte, inArray, ne, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	attendance,
	attendanceOp,
	attendanceReview,
	batch,
	classSession,
	member,
	membership,
	membershipMember,
	membershipPeriod
} from '../db/schema';
import { coverageOn } from '#lib/domain/billing.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { addDays } from '#lib/format.ts';
import { assertClassHeld, lockAttendanceDay } from './attendance';
import { audit } from './audit';
import { rebillDay } from './billing';
import { authorize, RuleError } from './errors';
import { assertOpen } from './ledger';
import { runningOn } from './memberships';

const ABSENT_STREAK = 7;
const INACTIVE_DAYS = 30;
const RENEWAL_NOTICE_DAYS = 7;

/** Members an owner should follow up with today. */
export async function needsAttention(db: Db, actor: Actor, today: StudioDate) {
	authorize(actor, 'billing.manage');

	const active = await db
		.select({ id: member.id, fullName: member.fullName, joiningDate: member.joiningDate })
		.from(member)
		.where(eq(member.status, 'active'))
		.orderBy(asc(member.fullName));
	const ids = active.map((m) => m.id);
	if (ids.length === 0) return { renewals: [], inactive: [], absentStreak: [] };

	// All four follow-up lists depend only on the active members and date.
	const [plans, renewals, lastVisits, recent] = await Promise.all([
		db
			.select({
				memberId: membershipMember.memberId,
				membershipId: membership.id,
				kind: membership.kind
			})
			.from(membershipMember)
			.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
			.where(and(inArray(membershipMember.memberId, ids), runningOn(today))),
		upcomingRenewals(db, today, RENEWAL_NOTICE_DAYS),
		db
			.select({ memberId: attendance.memberId, last: sql<string>`max(${attendance.date})` })
			.from(attendance)
			.where(and(inArray(attendance.memberId, ids), eq(attendance.status, 'present')))
			.groupBy(attendance.memberId),
		db
			.select({ memberId: attendance.memberId, status: attendance.status, date: attendance.date })
			.from(attendance)
			.innerJoin(classSession, eq(classSession.id, attendance.sessionId))
			.where(
				and(
					inArray(attendance.memberId, ids),
					gte(attendance.date, addDays(today, -ABSENT_STREAK * 3)),
					// Nobody missed a class that wasn't held.
					or(eq(attendance.status, 'present'), ne(classSession.status, 'cancelled'))
				)
			)
			.orderBy(desc(attendance.date))
	]);
	const planOf = new Map(plans.map((p) => [p.memberId, p]));

	// Per-class members (or not yet on any plan) who haven't come for 30 days.
	const lastOf = new Map(lastVisits.map((v) => [v.memberId, v.last]));
	const since = addDays(today, -INACTIVE_DAYS);
	const inactive = active
		.filter((m) => planOf.get(m.id)?.kind !== 'monthly')
		.map((m) => ({ ...m, lastVisit: lastOf.get(m.id) ?? null }))
		.filter((m) => (m.lastVisit ?? m.joiningDate) <= since);

	// Seven absences in a row in their own classes.
	const absentStreak = active.filter((m) => {
		const marks = recent.filter((r) => r.memberId === m.id).slice(0, ABSENT_STREAK);
		return marks.length === ABSENT_STREAK && marks.every((r) => r.status === 'absent');
	});

	return { renewals, inactive, absentStreak };
}

/**
 * Active members on a running monthly plan whose paid months end within the given days
 * (or have just run out), with the date their next month starts.
 */
export async function upcomingRenewals(db: Db, today: StudioDate, withinDays: number) {
	const plans = await db
		.select({
			memberId: member.id,
			fullName: member.fullName,
			category: member.category,
			joiningDate: member.joiningDate,
			membershipId: membership.id
		})
		.from(membershipMember)
		.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
		.innerJoin(member, eq(member.id, membershipMember.memberId))
		.where(and(eq(member.status, 'active'), eq(membership.kind, 'monthly'), runningOn(today)))
		.orderBy(asc(member.fullName));
	if (!plans.length) return [];
	const periods = await db
		.select()
		.from(membershipPeriod)
		.where(
			inArray(
				membershipPeriod.membershipId,
				plans.map((p) => p.membershipId)
			)
		);
	const renewals = [];
	for (const plan of plans) {
		const own = periods.filter((p) => p.membershipId === plan.membershipId);
		const renewsOn = (coverageOn(own, today) ?? own.at(-1))?.to;
		if (renewsOn && renewsOn <= addDays(today, withinDays) && !coverageOn(own, renewsOn)) {
			renewals.push({
				id: plan.memberId,
				fullName: plan.fullName,
				category: plan.category,
				joiningDate: plan.joiningDate,
				membershipId: plan.membershipId,
				renewsOn
			});
		}
	}
	return renewals.sort((a, b) => a.renewsOn.localeCompare(b.renewsOn));
}

/** Marks that weren't applied automatically, oldest first. */
export async function attendanceReviews(db: Db, actor: Actor) {
	authorize(actor, 'billing.manage');
	const recorded = db
		.select({
			memberId: attendance.memberId,
			date: attendance.date,
			status: attendance.status,
			version: attendance.version,
			batchName: batch.name
		})
		.from(attendance)
		.innerJoin(classSession, eq(classSession.id, attendance.sessionId))
		.innerJoin(batch, eq(batch.id, classSession.batchId))
		.as('recorded');
	return db
		.select({
			id: attendanceReview.id,
			detail: attendanceReview.reason,
			intended: attendanceOp.intended,
			memberId: attendanceOp.memberId,
			fullName: member.fullName,
			date: classSession.date,
			sessionId: classSession.id,
			current: {
				status: recorded.status,
				batchName: recorded.batchName,
				version: recorded.version
			}
		})
		.from(attendanceReview)
		.innerJoin(attendanceOp, eq(attendanceOp.opId, attendanceReview.opId))
		.innerJoin(member, eq(member.id, attendanceOp.memberId))
		.innerJoin(classSession, eq(classSession.id, attendanceOp.sessionId))
		.leftJoin(
			recorded,
			and(eq(recorded.memberId, attendanceOp.memberId), eq(recorded.date, classSession.date))
		)
		.where(eq(attendanceReview.status, 'open'))
		.orderBy(asc(attendanceReview.createdAt));
}

/** An owner's decision on a held-back mark: apply it as it was meant, or let it go. */
export async function resolveAttendanceReview(
	database: Database,
	actor: Actor,
	reviewId: string,
	decision: 'apply' | 'dismiss',
	seenVersion?: number
) {
	authorize(actor, 'billing.manage');
	await database.transaction(async (tx) => {
		const lookup = tx
			.select({
				status: attendanceReview.status,
				opId: attendanceReview.opId,
				memberId: attendanceOp.memberId,
				sessionId: attendanceOp.sessionId,
				intended: attendanceOp.intended,
				date: classSession.date
			})
			.from(attendanceReview)
			.innerJoin(attendanceOp, eq(attendanceOp.opId, attendanceReview.opId))
			.innerJoin(classSession, eq(classSession.id, attendanceOp.sessionId))
			.where(eq(attendanceReview.id, reviewId));
		if (decision === 'apply') {
			// Take the day lock before any row locks, then check the review again.
			const [target] = await lookup;
			if (!target) throw new RuleError('not_found');
			await lockAttendanceDay(tx, target.memberId, target.date);
		}
		const [review] = await lookup.for('update', { of: attendanceReview });
		if (!review) throw new RuleError('not_found');
		if (review.status !== 'open') throw new RuleError('already_resolved');
		// A locked month's attendance can't change, even when no money moves.
		await assertOpen(tx, review.date);

		if (decision === 'apply') {
			await assertClassHeld(tx, review.sessionId);
			const [person] = await tx
				.select({ joiningDate: member.joiningDate })
				.from(member)
				.where(eq(member.id, review.memberId));
			if (review.intended === 'present' && review.date < person.joiningDate)
				throw new RuleError('before_joining');
			const [current] = await tx
				.select()
				.from(attendance)
				.where(and(eq(attendance.memberId, review.memberId), eq(attendance.date, review.date)))
				.for('update');
			if ((current?.version ?? 0) !== seenVersion) throw new RuleError('attendance_changed');
			if (current) {
				await tx
					.update(attendance)
					.set({
						status: review.intended,
						sessionId: review.sessionId,
						version: current.version + 1,
						updatedBy: actor.userId,
						updatedAt: new Date()
					})
					.where(eq(attendance.id, current.id));
			} else {
				await tx.insert(attendance).values({
					memberId: review.memberId,
					date: review.date,
					sessionId: review.sessionId,
					status: review.intended,
					updatedBy: actor.userId
				});
			}
			await rebillDay(tx, actor, review.memberId, review.date);
		}
		await tx
			.update(attendanceReview)
			.set({ status: 'resolved', resolvedBy: actor.userId, resolvedAt: new Date() })
			.where(eq(attendanceReview.id, reviewId));
		await audit(tx, actor, {
			action: `attendance.review.${decision}`,
			entity: 'attendance',
			entityId: review.memberId,
			data: { reviewId, date: review.date, intended: review.intended }
		});
	});
}
