import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	member,
	membership,
	membershipMember,
	membershipPeriod,
	packagePrice,
	pkg
} from '../db/schema';
import { nextRenewal } from '#lib/domain/billing.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { priceOn } from '#lib/domain/pricing.ts';
import { audit } from './audit';
import { postCharge } from './bills';
import { partyOfMember } from './ledger';
import { authorize, RuleError } from './errors';

export type MembershipKind = 'per_class' | 'monthly';

export type MembershipInput = {
	kind: MembershipKind;
	packageId: string;
	/** One member, or the two members of an owner-chosen pair. */
	memberIds: string[];
	startDate: StudioDate;
	/** A negotiated recurring rate replacing the package price. */
	customRatePaise?: number | null;
};

/** Memberships that are running on a date: started, and not yet ended. */
export const runningOn = (date: StudioDate) =>
	and(
		lte(membership.startDate, date),
		or(isNull(membership.endedOn), gt(membership.endedOn, date))
	);

/** The package price in force on a date, in paise. */
export async function packagePriceOn(db: Db, packageId: string, date: StudioDate) {
	const prices = await db
		.select()
		.from(packagePrice)
		.where(eq(packagePrice.packageId, packageId))
		.orderBy(asc(packagePrice.effectiveFrom));
	const price = priceOn(prices, date);
	if (!price) throw new RuleError('no_price');
	return price;
}

export async function createMembership(database: Database, actor: Actor, input: MembershipInput) {
	authorize(actor, 'billing.manage');
	return database.transaction((tx) => insertMembership(tx, actor, input));
}

/** Locks people in a fixed order, so two plans made at once can't share someone. */
export async function lockMembers(tx: Db, memberIds: string[]) {
	await tx
		.select({ id: member.id })
		.from(member)
		.where(inArray(member.id, memberIds))
		.orderBy(asc(member.id))
		// Not a plain update lock: saving attendance already holds a light lock on its member.
		.for('no key update');
}

/** Checks and writes a new membership inside the caller's transaction. */
export async function insertMembership(
	tx: Db,
	actor: Actor,
	input: MembershipInput,
	/** Who pays, when a plan being replaced already settled that. */
	keepParty?: string
) {
	const memberIds = [...new Set(input.memberIds)];
	if (memberIds.length === 0 || memberIds.length > 2) {
		throw new RuleError('required', 'memberIds');
	}
	if (input.customRatePaise != null && input.customRatePaise < 0) {
		throw new RuleError('invalid_amount', 'customRatePaise');
	}
	await lockMembers(tx, memberIds);
	const [chosen] = await tx.select().from(pkg).where(eq(pkg.id, input.packageId));
	if (!chosen) throw new RuleError('not_found', 'packageId');
	// The package's make-up must match the people: a pair package needs exactly the pair.
	const people = await tx
		.select({ id: member.id, category: member.category })
		.from(member)
		.where(inArray(member.id, memberIds));
	if (people.length !== memberIds.length) throw new RuleError('not_found', 'memberIds');
	if (chosen.composition.length !== memberIds.length) {
		throw new RuleError('package_needs_pair', 'packageId');
	}
	const sorted = (list: readonly string[]) => [...list].sort().join(',');
	if (sorted(chosen.composition) !== sorted(people.map((p) => p.category))) {
		throw new RuleError('package_category_mismatch', 'packageId');
	}

	// Never two memberships at once for anyone: no overlapping pairs.
	const [overlap] = await tx
		.select({ id: membership.id })
		.from(membership)
		.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
		.where(
			and(
				inArray(membershipMember.memberId, memberIds),
				or(isNull(membership.endedOn), gt(membership.endedOn, input.startDate)),
				// A plan replaced from its very first day never ran.
				everRan()
			)
		)
		.limit(1);
	if (overlap) throw new RuleError('already_has_membership', 'memberIds');

	const [created] = await tx
		.insert(membership)
		.values({
			kind: input.kind,
			packageId: input.packageId,
			customRatePaise: input.customRatePaise ?? null,
			anchorDate: input.kind === 'monthly' ? input.startDate : null,
			startDate: input.startDate,
			// The person the plan is set up for pays; a partner from another family doesn't.
			party: keepParty ?? (await partyOfMember(tx, memberIds[0])),
			createdBy: actor.userId
		})
		.returning({ id: membership.id });
	await tx
		.insert(membershipMember)
		.values(memberIds.map((memberId) => ({ membershipId: created.id, memberId })));

	if (input.kind === 'monthly') {
		await addPeriod(tx, actor, {
			membershipId: created.id,
			packageId: input.packageId,
			customRatePaise: input.customRatePaise ?? null,
			anchor: input.startDate,
			from: input.startDate
		});
	}
	await audit(tx, actor, {
		action: 'membership.create',
		entity: 'membership',
		entityId: created.id,
		data: { ...input, memberIds }
	});
	return created;
}

/** Adds one paid month from `from` to the next anchored renewal, with its charge. */
export async function addPeriod(
	tx: Db,
	actor: Actor,
	p: {
		membershipId: string;
		packageId: string;
		customRatePaise: number | null;
		anchor: StudioDate;
		from: StudioDate;
	}
) {
	const amountPaise =
		p.customRatePaise ?? (await packagePriceOn(tx, p.packageId, p.from)).monthlyPaise;
	const to = nextRenewal(p.anchor, p.from);
	const [period] = await tx
		.insert(membershipPeriod)
		.values({
			membershipId: p.membershipId,
			from: p.from,
			to,
			amountPaise,
			createdBy: actor.userId
		})
		.returning();
	await postCharge(tx, actor, {
		membershipId: p.membershipId,
		kind: 'month',
		date: p.from,
		serviceTo: to,
		periodId: period.id,
		amountPaise,
		note: `${p.from} – ${to}`
	});
	return period;
}

export async function endMembership(
	database: Database,
	actor: Actor,
	id: string,
	endedOn: StudioDate,
	reason?: string | null
) {
	authorize(actor, 'billing.manage');
	await database.transaction(async (tx) => {
		const [found] = await tx.select().from(membership).where(eq(membership.id, id));
		if (!found) throw new RuleError('not_found');
		if (endedOn < found.startDate) throw new RuleError('end_before_start', 'endedOn');
		// A month already paid for runs to its end: the plan stops when the paid time does.
		const paid = await tx
			.select({ to: membershipPeriod.to })
			.from(membershipPeriod)
			.where(eq(membershipPeriod.membershipId, id));
		const paidUntil = paid.reduce((latest, p) => (p.to > latest ? p.to : latest), endedOn);
		await tx.update(membership).set({ endedOn: paidUntil }).where(eq(membership.id, id));
		await audit(tx, actor, {
			action: 'membership.end',
			entity: 'membership',
			entityId: id,
			reason: reason?.trim() || null,
			data: { endedOn: paidUntil }
		});
	});
}

/** Leaves out plans replaced or ended on their first day or before it: they never ran. */
export const everRan = () =>
	or(isNull(membership.endedOn), gt(membership.endedOn, membership.startDate));

/** A member's plan now (or the next one, if it is still to start) and the ones before it. */
export function splitPlans<T extends { startDate: StudioDate; endedOn: StudioDate | null }>(
	plans: T[],
	today: StudioDate
) {
	const ran = plans.filter((p) => !p.endedOn || p.endedOn > p.startDate);
	return {
		current: ran.find((p) => !p.endedOn || p.endedOn > today) ?? null,
		past: ran.filter((p) => p.endedOn && p.endedOn <= today)
	};
}

/** A member's memberships, newest first, with partners, package and paid months. */
export async function membershipsOf(db: Db, memberId: string) {
	const links = await db
		.select({ membershipId: membershipMember.membershipId })
		.from(membershipMember)
		.where(eq(membershipMember.memberId, memberId));
	if (links.length === 0) return [];
	return db.query.membership.findMany({
		where: inArray(
			membership.id,
			links.map((l) => l.membershipId)
		),
		orderBy: (m, { desc }) => [desc(m.startDate), desc(m.createdAt)],
		with: {
			package: true,
			members: { with: { member: { columns: { id: true, fullName: true } } } },
			periods: { orderBy: [asc(membershipPeriod.from)] }
		}
	});
}

/** The membership a member is on for a date, if any. */
export async function membershipOn(db: Db, memberId: string, date: StudioDate) {
	const [found] = await db
		.select({ id: membership.id })
		.from(membership)
		.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
		.where(and(eq(membershipMember.memberId, memberId), runningOn(date)))
		.orderBy(sql`${membership.startDate} desc`)
		.limit(1);
	if (!found) return null;
	return db.query.membership.findFirst({
		where: eq(membership.id, found.id),
		with: { members: true, periods: { orderBy: [asc(membershipPeriod.from)] } }
	});
}
