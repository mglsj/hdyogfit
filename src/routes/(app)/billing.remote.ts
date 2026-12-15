import * as v from 'valibot';
import { invalid, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { asc, eq, ne } from 'drizzle-orm';
import { database, db } from '#lib/server/db/index.ts';
import { member } from '#lib/server/db/schema.ts';
import { formIssues, guard, guardCall, requireActor, ruleMessage } from '#lib/server/guard.ts';
import {
	attendanceReviews,
	needsAttention,
	resolveAttendanceReview
} from '#lib/server/services/attention.ts';
import { openRenewalReviews, resolveRenewal } from '#lib/server/services/billing.ts';
import { authorize } from '#lib/server/services/errors.ts';
import {
	createMembership,
	endMembership,
	membershipsOf
} from '#lib/server/services/memberships.ts';
import { listPackages } from '#lib/server/services/packages.ts';
import { partyOfMember } from '#lib/server/services/payments.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { can } from '#lib/domain/permissions.ts';
import { rupeesToPaise } from '#lib/domain/pricing.ts';

const uuid = v.pipe(v.string(), v.uuid());

/** Everything waiting on an owner: decisions first, then people to follow up with. */
export const getAttention = query(async () => {
	const actor = requireActor();
	if (!can(actor, 'billing.manage')) return null;
	const today = studioToday();
	const [follow, renewals, marks] = await Promise.all([
		needsAttention(db, actor, today),
		openRenewalReviews(db, actor),
		attendanceReviews(db, actor)
	]);
	return { ...follow, renewalReviews: renewals, markReviews: marks };
});

export const decideRenewal = command(
	v.object({
		reviewId: uuid,
		decision: v.picklist(['renew_from_expiry', 'restart', 'charge_once', 'waive']),
		reason: v.optional(v.string())
	}),
	async (answer) => {
		const actor = requireActor();
		await guardCall(() => resolveRenewal(database, actor, answer.reviewId, answer));
		await getAttention().refresh();
	}
);

export const decideMark = command(
	v.object({ reviewId: uuid, decision: v.picklist(['apply', 'dismiss']) }),
	async ({ reviewId, decision }) => {
		const actor = requireActor();
		await guardCall(() => resolveAttendanceReview(database, actor, reviewId, decision));
		await getAttention().refresh();
	}
);

/** A member's plans, and what an owner needs to set up a new one. */
export const getMemberPlans = query(uuid, async (memberId) => {
	const actor = requireActor();
	if (!can(actor, 'billing.manage')) return null;
	const today = studioToday();
	const [plans, packages, partners] = await Promise.all([
		membershipsOf(db, memberId),
		listPackages(db, today),
		db
			.select({ id: member.id, fullName: member.fullName, category: member.category })
			.from(member)
			.where(ne(member.id, memberId))
			.orderBy(asc(member.fullName))
	]);
	const [self] = await db
		.select({ category: member.category, status: member.status })
		.from(member)
		.where(eq(member.id, memberId));
	const current = plans.find((p) => !p.endedOn || p.endedOn > today) ?? null;
	return {
		today,
		self,
		// Statements live with whoever pays the current plan (a partner's family may pay).
		party: current?.party ?? (await partyOfMember(db, memberId)),
		current: plans.find((p) => !p.endedOn || p.endedOn > today) ?? null,
		past: plans.filter((p) => p.endedOn && p.endedOn <= today),
		packages,
		partners
	};
});

const planForm = v.object({
	memberId: uuid,
	kind: v.picklist(['per_class', 'monthly']),
	packageId: v.pipe(v.string(), v.minLength(1)),
	partnerId: v.optional(v.string(), ''),
	startDate: v.pipe(v.string(), v.isoDate()),
	customRate: v.optional(v.string(), '')
});

export const startPlan = form(planForm, async (input, issue) => {
	const actor = requireActor();
	await guard(() => authorize(actor, 'billing.manage'));
	let customRatePaise: number | null = null;
	if (input.customRate.trim()) {
		customRatePaise = rupeesToPaise(input.customRate);
		if (customRatePaise === null) invalid(issue.customRate(ruleMessage('invalid_amount')));
	}
	await guard(
		() =>
			createMembership(database, actor, {
				kind: input.kind,
				packageId: input.packageId,
				memberIds: input.partnerId ? [input.memberId, input.partnerId] : [input.memberId],
				startDate: input.startDate,
				customRatePaise
			}),
		formIssues(issue, planForm, { memberIds: 'partnerId', customRatePaise: 'customRate' })
	);
	redirect(303, `/members/${input.memberId}`);
});

export const stopPlan = command(
	v.object({ membershipId: uuid, memberId: uuid }),
	async ({ membershipId, memberId }) => {
		const actor = requireActor();
		await guardCall(() => endMembership(database, actor, membershipId, studioToday()));
		await getMemberPlans(memberId).refresh();
	}
);
