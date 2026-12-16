import { and, asc, desc, eq, gte, inArray, lt, lte } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
	attendance,
	batch,
	bill,
	calendarException,
	classSession,
	member,
	membership,
	membershipMember,
	membershipPeriod,
	payment,
	pkg
} from '../db/schema';
import { coverageOn } from '#lib/domain/billing.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { addDays } from '#lib/format.ts';
import { activeAnnouncements } from './announcements';
import { upcomingRenewals } from './attention';
import { ForbiddenError } from './errors';
import { partyLabels } from './parties';
import { billTotals } from './bills';
import { runningOn } from './memberships';
import { summaryOf } from './payments';
import { studioDetails } from './studio';

const WEEK = 7;

type BillSnapshot = { members?: { id: string; fullName: string }[] };

function clientOnly(actor: Actor) {
	if (actor.role !== 'client') throw new ForbiddenError('portal.view');
}

/**
 * The payers whose balance and receipts a client may see: each granted person's own account
 * and their family's. (Owners agreed a guardian sees the whole family balance.) A plan paid by
 * another family shows only its bills, never that family's money.
 */
export async function clientParties(db: Db, actor: Actor): Promise<string[]> {
	if (!actor.memberIds.length) return [];
	const people = await db
		.select({ id: member.id, familyId: member.familyId })
		.from(member)
		.where(inArray(member.id, actor.memberIds));
	const parties = new Set<string>();
	for (const p of people) {
		parties.add(`member:${p.id}`);
		if (p.familyId) parties.add(`family:${p.familyId}`);
	}
	return [...parties];
}

/** Everyone who has paid for a granted person's plans, to find bills that name them. */
async function planPayers(db: Db, actor: Actor): Promise<string[]> {
	if (!actor.memberIds.length) return [];
	const plans = await db
		.selectDistinct({ party: membership.party })
		.from(membershipMember)
		.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
		.where(inArray(membershipMember.memberId, actor.memberIds));
	return plans.map((p) => p.party);
}

/** A bill a client may open: it names someone they were granted. */
export function namesGranted(actor: Actor, snapshot: unknown) {
	return ((snapshot as BillSnapshot).members ?? []).some((m) => actor.memberIds.includes(m.id));
}

/** Throws unless the client may see this payer's receipts and balance. */
export async function assertClientParty(db: Db, actor: Actor, party: string) {
	if (!(await clientParties(db, actor)).includes(party)) throw new ForbiddenError('portal.payer');
}

function assertGranted(actor: Actor, memberId: string) {
	clientOnly(actor);
	if (!actor.memberIds.includes(memberId)) throw new ForbiddenError('portal.member');
}

/** The family's people, their plans and what to know today: notices, dues, closures, renewals. */
export async function portalHome(db: Db, actor: Actor, today: StudioDate) {
	clientOnly(actor);
	const ids = actor.memberIds;
	const people = ids.length
		? await db
				.select({
					id: member.id,
					fullName: member.fullName,
					category: member.category,
					status: member.status,
					batchId: member.defaultBatchId,
					batchName: batch.name
				})
				.from(member)
				.leftJoin(batch, eq(batch.id, member.defaultBatchId))
				.where(inArray(member.id, ids))
				.orderBy(asc(member.fullName))
		: [];
	const plans = ids.length
		? await db
				.select({
					memberId: membershipMember.memberId,
					id: membership.id,
					kind: membership.kind,
					nameEn: pkg.nameEn,
					nameHi: pkg.nameHi,
					startDate: membership.startDate,
					endedOn: membership.endedOn
				})
				.from(membershipMember)
				.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
				.innerJoin(pkg, eq(pkg.id, membership.packageId))
				.where(and(inArray(membershipMember.memberId, ids), runningOn(today)))
				// The newest plan first, should two ever overlap.
				.orderBy(desc(membership.startDate))
		: [];
	const periods = plans.length
		? await db
				.select()
				.from(membershipPeriod)
				.where(
					inArray(
						membershipPeriod.membershipId,
						plans.map((p) => p.id)
					)
				)
		: [];

	const members = people.map((p) => {
		const plan = plans.find((x) => x.memberId === p.id);
		const own = plan ? periods.filter((x) => x.membershipId === plan.id) : [];
		const current = plan?.kind === 'monthly' ? (coverageOn(own, today) ?? own.at(-1)) : null;
		return {
			...p,
			plan: plan
				? {
						kind: plan.kind,
						nameEn: plan.nameEn,
						nameHi: plan.nameHi,
						// Monthly: the last day the plan covers (paid or not); per-class plans have none.
						validUntil: current ? addDays(current.to, -1) : null
					}
				: null
		};
	});

	const [notices, renewals, accounts, changes] = await Promise.all([
		activeAnnouncements(db, today),
		upcomingRenewals(db, today, WEEK),
		portalAccounts(db, actor),
		db
			.select({
				id: calendarException.id,
				date: calendarException.date,
				kind: calendarException.kind,
				batchId: calendarException.batchId,
				batchName: batch.name,
				startTime: calendarException.startTime,
				endTime: calendarException.endTime,
				reason: calendarException.reason
			})
			.from(calendarException)
			.leftJoin(batch, eq(batch.id, calendarException.batchId))
			.where(
				and(gte(calendarException.date, today), lte(calendarException.date, addDays(today, WEEK)))
			)
			.orderBy(asc(calendarException.date))
	]);
	const theirBatches = new Set(people.map((p) => p.batchId).filter(Boolean));

	return {
		members,
		notices: [
			...notices.map((n) => ({ kind: 'announcement' as const, ...n })),
			...renewals
				.filter((r) => ids.includes(r.id))
				.map((r) => ({
					kind: 'renewal' as const,
					fullName: r.fullName,
					// The last covered day, as on the plan card; renewsOn is the day after.
					date: addDays(r.renewsOn, -1)
				})),
			...accounts
				.filter((a) => a.due > 0)
				.map((a) => ({ kind: 'dues' as const, party: a.party, name: a.name, amount: a.due })),
			...changes
				.filter((c) => c.batchId === null || theirBatches.has(c.batchId))
				.map((c) => ({ ...c, change: c.kind, kind: 'closure' as const }))
		]
	};
}

/** Each payer's balance the client may see. */
async function portalAccounts(db: Db, actor: Actor) {
	const parties = await clientParties(db, actor);
	if (!parties.length) return [];
	const labels = await partyLabels(db, parties);
	// Only payers that have ever been billed or paid are worth showing.
	const used = new Set(
		[
			...(await db.select({ party: bill.party }).from(bill).where(inArray(bill.party, parties))),
			...(await db
				.select({ party: payment.party })
				.from(payment)
				.where(inArray(payment.party, parties)))
		].map((r) => r.party)
	);
	const summaries = await Promise.all(
		parties
			.filter((p) => used.has(p))
			.map(async (party) => ({ ...(await summaryOf(db, party)), party }))
	);
	return summaries.map((s) => ({
		party: s.party,
		name: labels.get(s.party)?.name ?? '',
		due: s.due,
		credit: s.credit,
		summary: s
	}));
}

/** Balances, the bills that name a granted person and the receipts of their payers. */
export async function portalFees(db: Db, actor: Actor) {
	clientOnly(actor);
	const accounts = await portalAccounts(db, actor);
	const payers = [...new Set([...accounts.map((a) => a.party), ...(await planPayers(db, actor))])];
	const found = payers.length
		? await db.select().from(bill).where(inArray(bill.party, payers))
		: [];
	const shown = found.filter((b) => namesGranted(actor, b.snapshot));
	const totals = await billTotals(
		db,
		shown.map((b) => b.id)
	);
	const bills = shown
		.map((b) => {
			const t = totals.get(b.id)!;
			return {
				id: b.id,
				number: b.number,
				kind: b.kind,
				serviceFrom: b.serviceFrom,
				serviceTo: b.serviceTo,
				members: ((b.snapshot as BillSnapshot).members ?? []).map((m) => m.fullName),
				...t,
				state: t.due <= 0 ? ('paid' as const) : t.paid > 0 ? ('partial' as const) : ('due' as const)
			};
		})
		.sort((a, b) => b.serviceFrom.localeCompare(a.serviceFrom) || b.number.localeCompare(a.number));
	const receipts = accounts
		.flatMap((a) => a.summary.payments)
		.sort((a, b) => b.receivedOn.localeCompare(a.receivedOn));
	return {
		accounts: accounts.map((a) => ({ party: a.party, name: a.name, due: a.due, credit: a.credit })),
		bills,
		receipts
	};
}

/** One granted person's classes in a month, newest first. */
export async function portalAttendance(db: Db, actor: Actor, memberId: string, month: string) {
	assertGranted(actor, memberId);
	const from = `${month}-01`;
	const to = addDays(`${month}-28`, 4).slice(0, 7) + '-01';
	const days = await db
		.select({
			date: attendance.date,
			status: attendance.status,
			batchName: batch.name
		})
		.from(attendance)
		.innerJoin(classSession, eq(classSession.id, attendance.sessionId))
		.innerJoin(batch, eq(batch.id, classSession.batchId))
		.where(
			and(eq(attendance.memberId, memberId), gte(attendance.date, from), lt(attendance.date, to))
		)
		.orderBy(desc(attendance.date));
	const [person] = await db
		.select({ fullName: member.fullName })
		.from(member)
		.where(eq(member.id, memberId));
	return {
		fullName: person?.fullName ?? '',
		month,
		days,
		present: days.filter((d) => d.status === 'present').length,
		absent: days.filter((d) => d.status === 'absent').length
	};
}

/** A statement for one payer the client may see: every bill and payment, due and advance. */
export async function portalStatement(db: Db, actor: Actor, party: string) {
	clientOnly(actor);
	await assertClientParty(db, actor, party);
	const [summary, studio] = await Promise.all([summaryOf(db, party), studioDetails(db)]);
	return { ...summary, party, studio };
}
