import * as v from 'valibot';
import { invalid, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { asc, eq, ne } from 'drizzle-orm';
import { database, db } from '#lib/server/db/index.ts';
import { member, pkg } from '#lib/server/db/schema.ts';
import { formIssues, guard, guardCall, requireActor, ruleMessage } from '#lib/server/guard.ts';
import {
	attendanceReviews,
	needsAttention,
	resolveAttendanceReview
} from '#lib/server/services/attention.ts';
import {
	openRenewalReviews,
	resolveRenewal,
	visitsWithoutPlan,
	waiveVisitsWithoutPlan
} from '#lib/server/services/billing.ts';
import * as plans from '#lib/server/services/plans.ts';
import { authorize, RuleError } from '#lib/server/services/errors.ts';
import { endMembership, membershipsOf, splitPlans } from '#lib/server/services/memberships.ts';
import { planPrices } from '#lib/server/services/packages.ts';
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
	const [follow, renewals, marks, planless] = await Promise.all([
		needsAttention(db, actor, today),
		openRenewalReviews(db, actor),
		attendanceReviews(db, actor),
		visitsWithoutPlan(db, actor)
	]);
	return { ...follow, renewalReviews: renewals, markReviews: marks, planless };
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
	v.object({
		reviewId: uuid,
		decision: v.picklist(['apply', 'dismiss']),
		seenVersion: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)))
	}),
	async ({ reviewId, decision, seenVersion }) => {
		const actor = requireActor();
		const problem = await guardCall(async () => {
			if (decision === 'apply' && seenVersion === undefined) return 'attendance_changed';
			try {
				await resolveAttendanceReview(database, actor, reviewId, decision, seenVersion);
				return null;
			} catch (e) {
				if (e instanceof RuleError && e.code === 'attendance_changed') return e.code;
				throw e;
			}
		});
		// SvelteKit drops query refreshes when a command throws.
		await getAttention().refresh();
		return { problem };
	}
);

/** Lets the visits without a plan that the owner was shown go uncharged. */
export const waivePlanless = command(
	v.object({
		memberId: uuid,
		dates: v.pipe(v.array(v.pipe(v.string(), v.isoDate())), v.minLength(1), v.maxLength(1000)),
		reason: v.string()
	}),
	async ({ memberId, dates, reason }) => {
		const actor = requireActor();
		await guardCall(() => waiveVisitsWithoutPlan(database, actor, memberId, dates, reason));
		await getAttention().refresh();
	}
);

/** A member's plans, and what an owner needs to set up a new one. */
export const getMemberPlans = query(uuid, async (memberId) => {
	const actor = requireActor();
	if (!can(actor, 'billing.manage')) return null;
	const today = studioToday();
	const [memberships, packages, partners, [self], planless] = await Promise.all([
		membershipsOf(db, memberId),
		db
			.select({ id: pkg.id, nameEn: pkg.nameEn, nameHi: pkg.nameHi })
			.from(pkg)
			.orderBy(asc(pkg.sort)),
		db
			.select({ id: member.id, fullName: member.fullName, category: member.category })
			.from(member)
			.where(ne(member.id, memberId))
			.orderBy(asc(member.fullName)),
		db
			.select({ category: member.category, status: member.status })
			.from(member)
			.where(eq(member.id, memberId)),
		visitsWithoutPlan(db, actor, memberId)
	]);
	const { current, past } = splitPlans(memberships, today);
	return {
		today,
		self,
		/** Days they came that no plan covers, oldest first. */
		unplanned: planless[0]?.dates ?? [],
		// Statements live with whoever pays the current plan (a partner's family may pay).
		party: current?.party ?? (await partyOfMember(db, memberId)),
		current,
		past,
		packages,
		partners
	};
});

export const getPlanPrices = query(v.pipe(v.string(), v.isoDate()), (start) =>
	guardCall(() => {
		authorize(requireActor(), 'billing.manage');
		return planPrices(db, start);
	})
);

const planForm = v.object({
	memberId: uuid,
	/** The plan this one replaces, if they're already on one. */
	replaces: v.optional(v.string(), ''),
	kind: v.picklist(['per_class', 'monthly']),
	packageId: v.pipe(v.string(), v.minLength(1)),
	partnerId: v.optional(v.string(), ''),
	startDate: v.pipe(v.string(), v.isoDate()),
	quotedPaise: v.string(),
	/** The fees the owner was shown coming off, as getPlanChange gave them. */
	shownChange: v.optional(v.string()),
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
	if (!/^\d+$/.test(input.quotedPaise)) invalid(issue.packageId(ruleMessage('no_price')));
	const plan = {
		quotedPaise: Number(input.quotedPaise),
		kind: input.kind,
		packageId: input.packageId,
		memberIds: input.partnerId ? [input.memberId, input.partnerId] : [input.memberId],
		startDate: input.startDate,
		customRatePaise
	};
	await guard(
		async () => {
			const shown = input.shownChange;
			if (input.replaces && shown === undefined) throw new RuleError('plan_fees_changed');
			const old = input.replaces
				? (await membershipsOf(db, input.memberId)).find((p) => p.id === input.replaces)
				: undefined;
			// A plan already ending by then stays as it is; the new one simply follows it.
			try {
				if (old && (!old.endedOn || old.endedOn > input.startDate)) {
					await plans.changePlan(database, actor, old.id, plan, shown);
				} else {
					const follows = old && shown !== undefined ? { id: old.id, shown } : undefined;
					await plans.startPlan(database, actor, plan, follows);
				}
			} catch (e) {
				if (e instanceof RuleError && e.code === 'plan_price_changed') {
					await getPlanPrices(input.startDate).refresh();
				}
				throw e;
			}
		},
		formIssues(issue, planForm, { memberIds: 'partnerId', customRatePaise: 'customRate' })
	);
	redirect(303, `/members/${input.memberId}`);
});

/** What changing a plan from a day takes off, shown before saving. */
export const getPlanChange = query(
	v.object({
		membershipId: uuid,
		from: v.pipe(v.string(), v.isoDate()),
		memberIds: v.pipe(v.array(uuid), v.minLength(1), v.maxLength(2)),
		kind: v.picklist(['per_class', 'monthly'])
	}),
	({ membershipId, from, ...next }) =>
		guardCall(() => plans.planChangeEffect(db, requireActor(), membershipId, from, next))
);

export const stopPlan = command(
	v.object({ membershipId: uuid, memberId: uuid }),
	async ({ membershipId, memberId }) => {
		const actor = requireActor();
		await guardCall(() => endMembership(database, actor, membershipId, studioToday()));
		await getMemberPlans(memberId).refresh();
	}
);
