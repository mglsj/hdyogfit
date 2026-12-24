import { and, asc, eq, gt, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	attendance,
	bill,
	charge,
	membership,
	membershipMember,
	membershipPeriod,
	renewalReview
} from '../db/schema';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { rebillDay, rebillEndedPlans } from './billing';
import { postCharge } from './bills';
import { authorize, RuleError } from './errors';
import { isLocked, partyOfMember } from './ledger';
import { everRan, insertMembership, lockMembers, type MembershipInput } from './memberships';

/**
 * Sets up a plan and brings the classes already attended since its first day under it: a
 * per-class plan charges them, a monthly one covers them (or asks, past its paid month).
 */
export async function startPlan(database: Database, actor: Actor, input: MembershipInput) {
	authorize(actor, 'billing.manage');
	return database.transaction(async (tx) => {
		// A class their old plan charged on its last day moves to the new one. Before the new
		// bill, so money already paid on it goes towards that.
		await lockMembers(tx, input.memberIds);
		await rebillEndedPlans(tx, actor, input.memberIds, input.startDate, input.memberIds);
		const created = await insertMembership(tx, actor, input);
		await rebillSince(tx, actor, input.memberIds, input.startDate);
		return created;
	});
}

/**
 * Replaces a plan from a day on. Its fees for classes from that day, and for every paid
 * month that runs into it, come off (anything already paid on them becomes advance); the
 * new plan then applies from that day. Everything before stays as it was.
 */
export async function changePlan(
	database: Database,
	actor: Actor,
	membershipId: string,
	input: MembershipInput
) {
	authorize(actor, 'billing.manage');
	const from = input.startDate;
	return database.transaction(async (tx) => {
		// Even with no fees to move, a locked month's plans can't be rewritten.
		if (await isLocked(tx, from)) throw new RuleError('month_locked', 'startDate');
		const before = await membersOf(tx, await plansReplaced(tx, membershipId, from));
		const people = [...new Set([...before, ...input.memberIds])];
		await lockMembers(tx, people);
		const replaced = await plansReplaced(tx, membershipId, from);
		const lockedPlans = await tx
			.select()
			.from(membership)
			.where(inArray(membership.id, replaced))
			.orderBy(asc(membership.id))
			.for('update');
		const old = lockedPlans.find((p) => p.id === membershipId);
		if (!old) throw new RuleError('not_found');
		if (old.endedOn && (old.endedOn <= from || old.endedOn <= old.startDate)) {
			throw new RuleError('plan_already_ended', 'startDate');
		}

		const { months, classes } = await feesFrom(tx, replaced, from);
		const since = months[0] && months[0].from < from ? months[0].from : from;
		// Lock the visits the replacement may answer before corrections lock the payer.
		await tx
			.select({ id: renewalReview.id })
			.from(renewalReview)
			.where(and(inArray(renewalReview.memberId, people), gte(renewalReview.date, since)))
			.orderBy(asc(renewalReview.id))
			.for('update');
		for (const month of months) {
			// A paid month that began in a locked month is taken off in the open month of
			// the change, so the locked books stay as they were.
			const locked = await isLocked(tx, month.from);
			await postCharge(tx, actor, {
				membershipId: month.membershipId,
				kind: 'month',
				date: month.from,
				postOn: locked ? from : month.from,
				serviceTo: month.to,
				periodId: month.id,
				amountPaise: -month.amountPaise
			});
			await tx.delete(membershipPeriod).where(eq(membershipPeriod.id, month.id));
		}
		for (const c of classes) {
			await postCharge(tx, actor, {
				membershipId: c.membershipId,
				kind: c.kind,
				date: c.date,
				postOn: c.kind === 'visit' && (await isLocked(tx, c.date)) ? from : c.date,
				// Visit charges carry whose visit it was in the note (see rebillDay).
				memberId: c.kind === 'visit' ? c.note! : undefined,
				note: c.kind === 'visit' ? c.note : null,
				amountPaise: -c.amountPaise
			});
		}
		await tx
			.update(membership)
			.set({ endedOn: sql`greatest(${membership.startDate}, ${from}::date)` })
			.where(inArray(membership.id, replaced));
		// Questions about the old plan's visits are asked again below if they still stand.
		await tx
			.update(renewalReview)
			.set({ status: 'resolved', decision: 'withdrawn', decidedAt: new Date() })
			.where(
				and(
					inArray(renewalReview.membershipId, replaced),
					eq(renewalReview.status, 'open'),
					gte(renewalReview.date, from)
				)
			);

		// Renewals that added a month taken off no longer answer the visits they were for.
		if (months.length) {
			await tx
				.update(renewalReview)
				.set({ status: 'resolved', decision: 'withdrawn', decidedAt: new Date() })
				.where(
					and(
						inArray(renewalReview.membershipId, replaced),
						inArray(renewalReview.decision, ['renew_from_expiry', 'restart']),
						gte(renewalReview.date, months[0].from)
					)
				);
		}

		// A class someone joining was charged on their own plan's last day, as in startPlan.
		await rebillEndedPlans(tx, actor, input.memberIds, from, input.memberIds);
		const parties = [];
		for (const id of input.memberIds) parties.push(await partyOfMember(tx, id));
		const created = await insertMembership(
			tx,
			actor,
			input,
			parties.includes(old.party) ? old.party : undefined
		);
		// Everyone from both plans: a partner left out now needs a plan of their own. A month
		// taken off may also have covered classes before the change, which are asked about.
		await rebillSince(tx, actor, people, since);
		await audit(tx, actor, {
			action: 'membership.change',
			entity: 'membership',
			entityId: created.id,
			data: {
				replaces: membershipId,
				from,
				takenOff: [...months, ...classes].reduce((sum, x) => sum + x.amountPaise, 0)
			}
		});
		return created;
	});
}

/** What changing a plan from a day would take off, to show before saving. */
export async function planChangeEffect(
	db: Db,
	actor: Actor,
	membershipId: string,
	from: StudioDate
) {
	authorize(actor, 'billing.manage');
	const { months, classes } = await feesFrom(db, await plansReplaced(db, membershipId, from), from);
	return {
		months: months.map((m) => ({ from: m.from, to: m.to, amountPaise: m.amountPaise })),
		classCount: classes.length,
		classPaise: classes.reduce((sum, c) => sum + c.amountPaise, 0)
	};
}

/**
 * The plan being changed, and any earlier ones of the same people that the new start
 * reaches back into (moving a start date earlier, twice).
 */
async function plansReplaced(db: Db, membershipId: string, from: StudioDate) {
	const [old] = await db.select().from(membership).where(eq(membership.id, membershipId));
	if (!old) throw new RuleError('not_found');
	const earlier = await db
		.selectDistinct({ id: membership.id })
		.from(membership)
		.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
		.where(
			and(
				inArray(membershipMember.memberId, await membersOf(db, [membershipId])),
				lt(membership.startDate, old.startDate),
				or(isNull(membership.endedOn), gt(membership.endedOn, from)),
				everRan()
			)
		);
	return [membershipId, ...earlier.map((e) => e.id)];
}

async function membersOf(db: Db, membershipIds: string[]) {
	const rows = await db
		.select({ memberId: membershipMember.memberId })
		.from(membershipMember)
		.where(inArray(membershipMember.membershipId, membershipIds));
	return rows.map((r) => r.memberId);
}

/** These plans' months that reach past a day, and their class fees from that day on. */
async function feesFrom(db: Db, membershipIds: string[], from: StudioDate) {
	const months = await db
		.select({
			id: membershipPeriod.id,
			membershipId: membershipPeriod.membershipId,
			from: membershipPeriod.from,
			to: membershipPeriod.to,
			amountPaise: sql<number>`coalesce(sum(${charge.amountPaise}), 0)::int`
		})
		.from(membershipPeriod)
		.leftJoin(bill, eq(bill.key, sql`'month:' || ${membershipPeriod.id}`))
		.leftJoin(charge, eq(charge.billId, bill.id))
		.where(
			and(
				inArray(membershipPeriod.membershipId, membershipIds),
				sql`${membershipPeriod.to} > ${from}`
			)
		)
		.groupBy(membershipPeriod.id)
		.orderBy(asc(membershipPeriod.from));
	const classes = await db
		.select({
			membershipId: charge.membershipId,
			kind: sql<'day' | 'visit'>`${charge.kind}`,
			date: charge.date,
			note: charge.note,
			amountPaise: sql<number>`sum(${charge.amountPaise})::int`
		})
		.from(charge)
		.where(
			and(
				inArray(charge.membershipId, membershipIds),
				inArray(charge.kind, ['day', 'visit']),
				gte(charge.date, from)
			)
		)
		.groupBy(charge.membershipId, charge.kind, charge.date, charge.note)
		.having(sql`sum(${charge.amountPaise}) <> 0`)
		.orderBy(asc(charge.date));
	return { months, classes };
}

/** Brings every class these people attended since a day in line with their plans. */
async function rebillSince(tx: Db, actor: Actor, memberIds: string[], from: StudioDate) {
	const visits = await tx
		.select({ memberId: attendance.memberId, date: attendance.date })
		.from(attendance)
		.where(
			and(
				inArray(attendance.memberId, memberIds),
				eq(attendance.status, 'present'),
				gte(attendance.date, from)
			)
		)
		.orderBy(asc(attendance.date));
	for (const visit of visits) await rebillDay(tx, actor, visit.memberId, visit.date);
}
