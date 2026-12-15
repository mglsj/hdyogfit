import { and, asc, eq, gt, inArray, min, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	attendance,
	charge,
	member,
	membership,
	membershipMember,
	membershipPeriod,
	renewalReview
} from '../db/schema';
import { coverageOn, dayTarget, nextRenewal, overlapsAny } from '#lib/domain/billing.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { postCharge } from './bills';
import { assertOpen, partyOfMember } from './ledger';
import { authorize, RuleError } from './errors';
import { addPeriod, membershipOn, packagePriceOn } from './memberships';

/** A member's own per-class rate on a date: their category's package price. */
async function individualRate(db: Db, memberId: string, date: StudioDate) {
	const [found] = await db
		.select({ category: member.category })
		.from(member)
		.where(eq(member.id, memberId));
	return (await packagePriceOn(db, found.category, date)).perClassPaise;
}

/**
 * Starts the default per-class membership for someone who attends without one, so the
 * visit is billed at their own category rate. It covers only the gap it fills: from the
 * visit until the next plan already set up for them, if any. Owners can change it later.
 */
async function ensureMembership(tx: Db, actor: Actor, memberId: string, date: StudioDate) {
	const existing = await membershipOn(tx, memberId, date);
	if (existing) return existing;
	// The same lock owners take when setting up plans, so the two can't overlap.
	const [found] = await tx
		.select({ category: member.category })
		.from(member)
		.where(eq(member.id, memberId))
		.for('update');
	const [next] = await tx
		.select({ startDate: min(membership.startDate) })
		.from(membership)
		.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
		.where(and(eq(membershipMember.memberId, memberId), gt(membership.startDate, date)));
	const [created] = await tx
		.insert(membership)
		.values({
			kind: 'per_class',
			packageId: found.category,
			startDate: date,
			endedOn: next?.startDate ?? null,
			party: await partyOfMember(tx, memberId),
			createdBy: actor.userId
		})
		.returning({ id: membership.id });
	await tx.insert(membershipMember).values({ membershipId: created.id, memberId });
	await audit(tx, actor, {
		action: 'membership.default',
		entity: 'membership',
		entityId: created.id,
		data: { memberId, packageId: found.category }
	});
	return (await membershipOn(tx, memberId, date))!;
}

/**
 * Brings a member's charges for one studio date in line with their attendance. Only the
 * server ever calls this, after a mark or undo has been applied.
 *
 * - Per class: bill the gap between what the day should cost and what was already
 *   billed (so a later arrival or a correction only moves the difference).
 * - Monthly: no charge; a visit outside every paid month asks an owner to decide.
 */
export async function rebillDay(tx: Db, actor: Actor, memberId: string, date: StudioDate) {
	const plan = await ensureMembership(tx, actor, memberId, date);
	// Partners may be marked at the same moment: bill one of them at a time.
	await tx
		.select({ id: membership.id })
		.from(membership)
		.where(eq(membership.id, plan.id))
		.for('update');
	const memberIds = plan.members.map((m) => m.memberId);
	const marks = await tx
		.select({ memberId: attendance.memberId })
		.from(attendance)
		.where(
			and(
				inArray(attendance.memberId, memberIds),
				eq(attendance.date, date),
				eq(attendance.status, 'present')
			)
		);
	const present = new Set(marks.map((m) => m.memberId));

	if (plan.kind === 'per_class') {
		const isPair = memberIds.length > 1;
		const rates: Record<string, number> = {};
		for (const id of memberIds) {
			rates[id] =
				!isPair && plan.customRatePaise != null
					? plan.customRatePaise
					: await individualRate(tx, id, date);
		}
		const pairRatePaise = isPair
			? (plan.customRatePaise ?? (await packagePriceOn(tx, plan.packageId, date)).perClassPaise)
			: null;
		const target = dayTarget({ memberIds, pairRatePaise }, rates, present);
		const [{ billed }] = await tx
			.select({ billed: sql<number>`coalesce(sum(${charge.amountPaise}), 0)::int` })
			.from(charge)
			.where(and(eq(charge.membershipId, plan.id), eq(charge.date, date), eq(charge.kind, 'day')));
		await postCharge(tx, actor, {
			membershipId: plan.id,
			kind: 'day',
			date,
			amountPaise: target - billed
		});
		return;
	}

	const covered = coverageOn(plan.periods, date);
	await rebillVisit(tx, actor, plan.id, memberId, date, present.has(memberId));
	if (present.has(memberId) && !covered) {
		await tx
			.insert(renewalReview)
			.values({ membershipId: plan.id, memberId, date })
			.onConflictDoUpdate({
				target: [renewalReview.membershipId, renewalReview.memberId, renewalReview.date],
				set: { status: 'open', decision: null, reason: null, decidedBy: null, decidedAt: null },
				setWhere: sql`${renewalReview.decision} = 'withdrawn'`
			});
	} else if (!present.has(memberId)) {
		// The visit was undone: nothing left to decide.
		await tx
			.update(renewalReview)
			.set({ status: 'resolved', decision: 'withdrawn', decidedAt: new Date() })
			.where(
				and(
					eq(renewalReview.memberId, memberId),
					eq(renewalReview.date, date),
					eq(renewalReview.status, 'open')
				)
			);
	}
}

/**
 * A single class billed on an expired monthly membership (the owner's "charge this one
 * class"). Kept in line with the visit: undoing it takes the charge back, and marking it
 * again bills it again. Visit charges carry the member's id so pairs bill each visit apart.
 */
async function rebillVisit(
	tx: Db,
	actor: Actor,
	membershipId: string,
	memberId: string,
	date: StudioDate,
	present: boolean
) {
	const [decided] = await tx
		.select({ id: renewalReview.id })
		.from(renewalReview)
		.where(
			and(
				eq(renewalReview.membershipId, membershipId),
				eq(renewalReview.memberId, memberId),
				eq(renewalReview.date, date),
				eq(renewalReview.decision, 'charge_once')
			)
		);
	const [{ billed }] = await tx
		.select({ billed: sql<number>`coalesce(sum(${charge.amountPaise}), 0)::int` })
		.from(charge)
		.where(
			and(
				eq(charge.membershipId, membershipId),
				eq(charge.date, date),
				eq(charge.kind, 'visit'),
				eq(charge.note, memberId)
			)
		);
	const target = present && decided ? await individualRate(tx, memberId, date) : 0;
	await postCharge(tx, actor, {
		membershipId,
		kind: 'visit',
		date,
		memberId,
		amountPaise: target - billed,
		note: memberId
	});
}

/** Visits on expired monthly memberships waiting for an owner, oldest first. */
export async function openRenewalReviews(db: Db, actor: Actor) {
	authorize(actor, 'billing.manage');
	return db
		.select({
			id: renewalReview.id,
			membershipId: renewalReview.membershipId,
			memberId: renewalReview.memberId,
			fullName: member.fullName,
			date: renewalReview.date
		})
		.from(renewalReview)
		.innerJoin(member, eq(member.id, renewalReview.memberId))
		.where(eq(renewalReview.status, 'open'))
		.orderBy(asc(renewalReview.date), asc(member.fullName));
}

export type RenewalDecision = 'renew_from_expiry' | 'restart' | 'charge_once' | 'waive';

/**
 * An owner's answer to a visit after expiry:
 * - renew_from_expiry: the next month runs on from the old renewal day,
 * - restart: a new month starts on the visit day, which becomes the new anchor,
 * - charge_once: bill this visit at the member's per-class rate,
 * - waive: let this visit go, with a reason.
 */
export async function resolveRenewal(
	database: Database,
	actor: Actor,
	reviewId: string,
	answer: { decision: RenewalDecision; reason?: string | null }
) {
	authorize(actor, 'billing.manage');
	const reason = answer.reason?.trim() || null;
	if (answer.decision === 'waive' && !reason) throw new RuleError('reason_required', 'reason');

	await database.transaction(async (tx) => {
		const [review] = await tx
			.select()
			.from(renewalReview)
			.where(eq(renewalReview.id, reviewId))
			.for('update');
		if (!review) throw new RuleError('not_found');
		if (review.status !== 'open') throw new RuleError('already_resolved');
		// A locked month's attendance can't change, even when no money moves.
		await assertOpen(tx, review.date);
		const [plan] = await tx
			.select()
			.from(membership)
			.where(eq(membership.id, review.membershipId))
			.for('update');
		const periods = await tx
			.select()
			.from(membershipPeriod)
			.where(eq(membershipPeriod.membershipId, plan.id))
			.orderBy(asc(membershipPeriod.from));

		if (answer.decision === 'renew_from_expiry') {
			// The paid month just before the visit, even if later months were added since.
			const before = periods.filter((p) => p.to <= review.date).at(-1) ?? periods[0];
			const to = nextRenewal(plan.anchorDate!, before.to);
			// Renewing from expiry must reach the visit; a longer gap is a lapse, so restart instead.
			if (to <= review.date) throw new RuleError('lapse_too_long', 'decision');
			if (overlapsAny(periods, { from: before.to, to })) {
				throw new RuleError('overlaps_paid_month', 'decision');
			}
			await addPeriod(tx, actor, {
				membershipId: plan.id,
				packageId: plan.packageId,
				customRatePaise: plan.customRatePaise,
				anchor: plan.anchorDate!,
				from: before.to
			});
		} else if (answer.decision === 'restart') {
			if (overlapsAny(periods, { from: review.date, to: nextRenewal(review.date, review.date) })) {
				throw new RuleError('overlaps_paid_month', 'decision');
			}
			await tx
				.update(membership)
				.set({ anchorDate: review.date })
				.where(eq(membership.id, plan.id));
			await addPeriod(tx, actor, {
				membershipId: plan.id,
				packageId: plan.packageId,
				customRatePaise: plan.customRatePaise,
				anchor: review.date,
				from: review.date
			});
		}

		const decided = {
			status: 'resolved' as const,
			decidedBy: actor.userId,
			decidedAt: new Date(),
			reason
		};
		await tx
			.update(renewalReview)
			.set({ ...decided, decision: answer.decision })
			.where(eq(renewalReview.id, reviewId));
		if (answer.decision === 'charge_once') {
			await rebillVisit(tx, actor, plan.id, review.memberId, review.date, true);
		}

		// A renewal also answers any other open visits the new month now covers.
		if (answer.decision === 'renew_from_expiry' || answer.decision === 'restart') {
			const nowPaid = await tx
				.select()
				.from(membershipPeriod)
				.where(eq(membershipPeriod.membershipId, plan.id));
			const others = await tx
				.select()
				.from(renewalReview)
				.where(and(eq(renewalReview.membershipId, plan.id), eq(renewalReview.status, 'open')));
			for (const other of others) {
				if (coverageOn(nowPaid, other.date)) {
					await tx
						.update(renewalReview)
						.set({ ...decided, decision: answer.decision })
						.where(eq(renewalReview.id, other.id));
				}
			}
		}
		await audit(tx, actor, {
			action: `renewal.${answer.decision}`,
			entity: 'membership',
			entityId: plan.id,
			reason,
			data: { reviewId, memberId: review.memberId, date: review.date }
		});
	});
}
