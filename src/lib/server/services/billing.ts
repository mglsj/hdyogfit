import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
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
import {
	coverageOn,
	dayTarget,
	nextRenewal,
	overlapsAny,
	renewalAnchor,
	type Period
} from '#lib/domain/billing.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { postCharge } from './bills';
import { assertOpen } from './ledger';
import { authorize, RuleError } from './errors';
import {
	addPeriod,
	lockMembers,
	lockMembership,
	membershipOn,
	packagePriceOn
} from './memberships';

/** A member's own per-class rate on a date: their category's package price. */
async function individualRate(db: Db, memberId: string, date: StudioDate) {
	const [found] = await db
		.select({ category: member.category })
		.from(member)
		.where(eq(member.id, memberId));
	return (await packagePriceOn(db, found.category, date)).perClassPaise;
}

/**
 * Someone came on a day no plan covers. Nothing is charged: an owner is asked to set up a
 * plan or let the visit go. Undoing the visit withdraws the question.
 */
async function askForPlan(tx: Db, memberId: string, date: StudioDate) {
	const [visit] = await tx
		.select({ id: attendance.id })
		.from(attendance)
		.where(
			and(
				eq(attendance.memberId, memberId),
				eq(attendance.date, date),
				eq(attendance.status, 'present')
			)
		);
	if (!visit) return closePlanQuestion(tx, memberId, date, 'withdrawn');
	if ((await waivedOn(tx, [memberId], date)).has(memberId)) return;
	await tx
		.insert(renewalReview)
		.values({ memberId, date })
		.onConflictDoUpdate({
			target: [renewalReview.memberId, renewalReview.date],
			targetWhere: sql`membership_id is null`,
			set: { status: 'open', decision: null, reason: null, decidedBy: null, decidedAt: null },
			setWhere: sql`${renewalReview.decision} in ('withdrawn', 'planned')`
		});
}

/** Which of these people had their visit on a day let go by an owner. */
async function waivedOn(tx: Db, memberIds: string[], date: StudioDate) {
	const rows = await tx
		.select({ memberId: renewalReview.memberId })
		.from(renewalReview)
		.where(
			and(
				inArray(renewalReview.memberId, memberIds),
				eq(renewalReview.date, date),
				eq(renewalReview.decision, 'waive')
			)
		);
	return new Set(rows.map((r) => r.memberId));
}

async function closePlanQuestion(
	tx: Db,
	memberId: string,
	date: StudioDate,
	decision: 'withdrawn' | 'planned'
) {
	await tx
		.update(renewalReview)
		.set({ status: 'resolved', decision, decidedAt: new Date() })
		.where(
			and(
				isNull(renewalReview.membershipId),
				eq(renewalReview.memberId, memberId),
				eq(renewalReview.date, date),
				eq(renewalReview.status, 'open')
			)
		);
}

/**
 * Brings a member's charges for one studio date in line with their attendance. Only the
 * server ever calls this, after a mark or undo has been applied.
 *
 * - Per class: bill the gap between what the day should cost and what was already
 *   billed (so a later arrival or a correction only moves the difference).
 * - Monthly: no charge; a visit outside every paid month asks an owner to decide.
 * - No plan: no charge; an owner is asked to set one up.
 */
export async function rebillDay(tx: Db, actor: Actor, memberId: string, date: StudioDate) {
	// The same lock owners take when setting up or changing plans, so the plan read here is
	// the one that stands: a change made at this moment either sees this visit or is seen.
	await lockMembers(tx, [memberId]);
	const plan = await membershipOn(tx, memberId, date);
	const stays = await rebillEndedPlans(tx, actor, [memberId], date, plan ? [memberId] : []);
	if (!plan && !stays) return askForPlan(tx, memberId, date);
	await closePlanQuestion(tx, memberId, date, 'planned');
	if (!plan) return;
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
	// A visit an owner let go stays free, whatever plan covers it later.
	const waived = await waivedOn(tx, memberIds, date);
	const present = new Set(marks.map((m) => m.memberId).filter((id) => !waived.has(id)));

	if (plan.kind === 'per_class') return rebillClassDay(tx, actor, plan, date, present);

	const covered = coverageOn(plan.periods, date);
	await rebillVisit(tx, actor, plan.id, memberId, date, present.has(memberId), plan.periods);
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

/** Bills the gap between what a per-class plan's day should cost and what was billed. */
async function rebillClassDay(
	tx: Db,
	actor: Actor,
	plan: {
		id: string;
		packageId: string;
		customRatePaise: number | null;
		members: { memberId: string }[];
	},
	date: StudioDate,
	present: Set<string>
) {
	const target = await classDayFee(tx, plan, date, present);
	await postCharge(tx, actor, {
		membershipId: plan.id,
		kind: 'day',
		date,
		amountPaise: target - (await billedForDay(tx, plan.id, date))
	});
}

/** What a per-class plan's day costs with these people present. */
async function classDayFee(
	tx: Db,
	plan: Parameters<typeof rebillClassDay>[2],
	date: StudioDate,
	present: Set<string>
) {
	const memberIds = plan.members.map((m) => m.memberId);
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
	return dayTarget({ memberIds, pairRatePaise }, rates, present);
}

async function billedForDay(tx: Db, membershipId: string, date: StudioDate) {
	const [{ billed }] = await tx
		.select({ billed: sql<number>`coalesce(sum(${charge.amountPaise}), 0)::int` })
		.from(charge)
		.where(
			and(eq(charge.membershipId, membershipId), eq(charge.date, date), eq(charge.kind, 'day'))
		);
	return billed;
}

/**
 * A per-class plan can end on a day it already charged. That class stays on it until a new plan
 * covers the day (`moved` are the people on one), so nobody pays for it twice and undoing the
 * visit still takes the fee off. Answers whether anyone asked about still has a class on it.
 */
export async function rebillEndedPlans(
	tx: Db,
	actor: Actor,
	memberIds: string[],
	date: StudioDate,
	moved: string[]
) {
	const ended = await perClassEndedOn(tx, memberIds, date);
	let stays = false;
	for (const { id } of ended) {
		await tx
			.select({ id: membership.id })
			.from(membership)
			.where(eq(membership.id, id))
			.for('update');
		const day = await endedDay(tx, id, date, moved);
		if (!day) continue;
		await rebillClassDay(tx, actor, day.plan, date, day.present);
		if (memberIds.some((m) => day.present.has(m))) stays = true;
	}
	return stays;
}

/** What rebillEndedPlans would take off once these people have a new plan, to show beforehand. */
export async function endedPlanFees(
	db: Db,
	memberIds: string[],
	date: StudioDate,
	except: string[]
) {
	const fees: number[] = [];
	for (const { id } of await perClassEndedOn(db, memberIds, date)) {
		if (except.includes(id)) continue;
		const day = await endedDay(db, id, date, memberIds);
		if (!day) continue;
		const off = day.billed - (await classDayFee(db, day.plan, date, day.present));
		if (off) fees.push(off);
	}
	return fees;
}

/** Per-class plans of these people that ended on this day. */
export async function perClassEndedOn(db: Db, memberIds: string[], date: StudioDate) {
	if (!memberIds.length) return [];
	return db
		.selectDistinct({ id: membership.id })
		.from(membership)
		.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
		.where(
			and(
				inArray(membershipMember.memberId, memberIds),
				eq(membership.kind, 'per_class'),
				eq(membership.endedOn, date)
			)
		)
		.orderBy(asc(membership.id));
}

/** A plan's last day, if it charged one, and who still has a class on it. */
async function endedDay(tx: Db, id: string, date: StudioDate, moved: string[]) {
	// Fees a plan change took off were asked about then, and aren't brought back.
	const billed = await billedForDay(tx, id, date);
	if (!billed) return null;
	const plan = (await tx.query.membership.findFirst({
		where: eq(membership.id, id),
		with: { members: true }
	}))!;
	const people = plan.members.map((m) => m.memberId);
	const marks = await tx
		.select({ memberId: attendance.memberId })
		.from(attendance)
		.where(
			and(
				inArray(attendance.memberId, people),
				eq(attendance.date, date),
				eq(attendance.status, 'present')
			)
		);
	const waived = await waivedOn(tx, people, date);
	const gone = new Set([...moved, ...(await movedOn(tx, id, people, date))]);
	const present = new Set<string>();
	for (const { memberId } of marks) {
		if (waived.has(memberId) || gone.has(memberId)) continue;
		if (await membershipOn(tx, memberId, date)) continue;
		present.add(memberId);
	}
	return { plan, billed, present };
}

/**
 * Who of an ended plan's people started another plan that day. Their class moved with them for
 * good, even if that plan has ended too: it keeps its own fee.
 */
async function movedOn(tx: Db, membershipId: string, people: string[], date: StudioDate) {
	const rows = await tx
		.select({ memberId: membershipMember.memberId })
		.from(membershipMember)
		.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
		.where(
			and(
				inArray(membershipMember.memberId, people),
				eq(membership.startDate, date),
				sql`${membership.createdAt} > (select m.created_at from membership m where m.id = ${membershipId})`
			)
		);
	return rows.map((r) => r.memberId);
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
	present: boolean,
	periods: Period[]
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
	const target =
		present && decided && !coverageOn(periods, date) ? await individualRate(tx, memberId, date) : 0;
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
			/** Ended or replaced: only this one class can still be charged or let go. */
			planEnded: sql<boolean>`${membership.endedOn} is not null`,
			membershipId: renewalReview.membershipId,
			memberId: renewalReview.memberId,
			fullName: member.fullName,
			date: renewalReview.date
		})
		.from(renewalReview)
		.innerJoin(membership, eq(membership.id, renewalReview.membershipId))
		.innerJoin(member, eq(member.id, renewalReview.memberId))
		.where(and(eq(renewalReview.status, 'open'), isNotNull(renewalReview.membershipId)))
		.orderBy(asc(renewalReview.date), asc(member.fullName));
}

/** People who came without any plan, each with the days they came, oldest first. */
export async function visitsWithoutPlan(db: Db, actor: Actor, memberId?: string) {
	authorize(actor, 'billing.manage');
	return db
		.select({
			memberId: renewalReview.memberId,
			fullName: member.fullName,
			dates: sql<string[]>`json_agg(${renewalReview.date} order by ${renewalReview.date})`
		})
		.from(renewalReview)
		.innerJoin(member, eq(member.id, renewalReview.memberId))
		.where(
			and(
				eq(renewalReview.status, 'open'),
				isNull(renewalReview.membershipId),
				memberId ? eq(renewalReview.memberId, memberId) : undefined
			)
		)
		.groupBy(renewalReview.memberId, member.fullName)
		.orderBy(sql`min(${renewalReview.date})`, asc(member.fullName));
}

/** Lets the visits without a plan that the owner was shown go uncharged, with a reason. */
export async function waiveVisitsWithoutPlan(
	database: Database,
	actor: Actor,
	memberId: string,
	dates: StudioDate[],
	reason: string
) {
	authorize(actor, 'billing.manage');
	if (!reason.trim()) throw new RuleError('reason_required', 'reason');
	await database.transaction(async (tx) => {
		for (const date of [...dates].sort()) await assertOpen(tx, date);
		const waived = await tx
			.update(renewalReview)
			.set({
				status: 'resolved',
				decision: 'waive',
				reason: reason.trim(),
				decidedBy: actor.userId,
				decidedAt: new Date()
			})
			.where(
				and(
					isNull(renewalReview.membershipId),
					eq(renewalReview.memberId, memberId),
					inArray(renewalReview.date, dates),
					eq(renewalReview.status, 'open')
				)
			)
			.returning({ date: renewalReview.date });
		if (!waived.length) throw new RuleError('already_resolved');
		await audit(tx, actor, {
			action: 'renewal.waive',
			entity: 'member',
			entityId: memberId,
			reason: reason.trim(),
			data: { dates: waived.map((w) => w.date).sort() }
		});
	});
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
		const [asked] = await tx
			.select({ membershipId: renewalReview.membershipId })
			.from(renewalReview)
			.where(eq(renewalReview.id, reviewId));
		// Visits without a plan have their own answers: set one up, or let them go.
		if (!asked?.membershipId) throw new RuleError('not_found');
		// The plan before the question, in the order billing and plan changes lock them.
		const plan = await lockMembership(tx, asked.membershipId);
		const [review] = await tx
			.select()
			.from(renewalReview)
			.where(eq(renewalReview.id, reviewId))
			.for('update');
		if (review.status !== 'open') throw new RuleError('already_resolved');
		// A locked month's attendance can't change, even when no money moves.
		await assertOpen(tx, review.date);
		// A month added to a plan that has ended would run into whatever replaced it.
		const renews = answer.decision === 'renew_from_expiry' || answer.decision === 'restart';
		if (renews && plan.endedOn) throw new RuleError('plan_replaced', 'decision');
		const periods = await tx
			.select()
			.from(membershipPeriod)
			.where(eq(membershipPeriod.membershipId, plan.id))
			.orderBy(asc(membershipPeriod.from));

		if (answer.decision === 'renew_from_expiry') {
			// The paid month just before the visit, even if later months were added since.
			const before = periods.filter((p) => p.to <= review.date).at(-1) ?? periods[0];
			const restarts = await tx
				.select({ date: renewalReview.date })
				.from(renewalReview)
				.where(and(eq(renewalReview.membershipId, plan.id), eq(renewalReview.decision, 'restart')));
			const anchor = renewalAnchor(
				periods,
				before.to,
				plan.anchorDate!,
				new Set(restarts.map((r) => r.date))
			);
			const to = nextRenewal(anchor, before.to);
			// Renewing from expiry must reach the visit; a longer gap is a lapse, so restart instead.
			if (to <= review.date) throw new RuleError('lapse_too_long', 'decision');
			if (overlapsAny(periods, { from: before.to, to })) {
				throw new RuleError('overlaps_paid_month', 'decision');
			}
			await addPeriod(tx, actor, {
				membershipId: plan.id,
				packageId: plan.packageId,
				customRatePaise: plan.customRatePaise,
				anchor,
				from: before.to,
				decision: answer.decision,
				reason
			});
		} else if (answer.decision === 'restart') {
			if (overlapsAny(periods, { from: review.date, to: nextRenewal(review.date, review.date) })) {
				throw new RuleError('overlaps_paid_month', 'decision');
			}
			if (periods.every((p) => p.to <= review.date)) {
				await tx
					.update(membership)
					.set({ anchorDate: review.date })
					.where(eq(membership.id, plan.id));
			}
			await addPeriod(tx, actor, {
				membershipId: plan.id,
				packageId: plan.packageId,
				customRatePaise: plan.customRatePaise,
				anchor: review.date,
				from: review.date,
				decision: answer.decision,
				reason
			});
		}

		// Adding a month already answered all the visits it covers.
		if (!renews) {
			await tx
				.update(renewalReview)
				.set({
					status: 'resolved',
					decision: answer.decision,
					decidedBy: actor.userId,
					decidedAt: new Date(),
					reason
				})
				.where(eq(renewalReview.id, reviewId));
			if (answer.decision === 'charge_once') {
				await rebillVisit(tx, actor, plan.id, review.memberId, review.date, true, periods);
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
