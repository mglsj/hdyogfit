import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { auditEvent, journalLine, membership, renewalReview } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { countRounds } from '../testing/rounds';
import { applyMarks, openRoster } from './attendance';
import {
	openRenewalReviews,
	resolveRenewal,
	visitsWithoutPlan,
	waiveVisitsWithoutPlan
} from './billing';
import { ForbiddenError, RuleError } from './errors';
import { lockMonth } from './finance';
import { balanceOf } from './ledger';
import { endMembership, membershipsOf, splitPlans } from './memberships';
import { registerMember, setMemberStatus, type RegisterMemberInput } from './members';
import { listNotifications } from './notifications';
import { planPrices, seedPackages, setPackagePrice } from './packages';
import { payerSummary, recordPayment } from './payments';
import { changePlan, planChangeEffect, startPlan } from './plans';
import { createBatch } from './schedule';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;
let batchId: string;
let kidId: string;
let siblingId: string;
let family: string;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
	await seedPackages(database.db, '2026-01-01');
	batchId = (
		await createBatch(database, owner, {
			name: 'Evening',
			capacity: null,
			eligibility: 'all',
			activeFrom: '2026-01-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '17:00',
			endTime: '18:00',
			instructorUserId: null
		})
	).id;
	const base: RegisterMemberInput = {
		fullName: 'Kiran Test',
		joiningDate: '2026-01-01',
		category: 'junior',
		defaultBatchId: batchId,
		family: { kind: 'new', name: 'Test' },
		guardians: [{ name: 'Guardian Test', phone: '9111111111', relation: 'mother' }]
	};
	kidId = (await registerMember(database, owner, base)).id;
	const kid = await database.db.query.member.findFirst({ where: (m, { eq }) => eq(m.id, kidId) });
	family = `family:${kid!.familyId}`;
	siblingId = (
		await registerMember(database, owner, {
			...base,
			fullName: 'Sibling Test',
			family: { kind: 'existing', familyId: kid!.familyId! }
		})
	).id;
});

async function came(memberId: string, date: string, intended: 'present' | 'absent' = 'present') {
	const { session, entries } = await openRoster(database, owner, batchId, date);
	const [result] = await applyMarks(database, owner, date, [
		{
			opId: crypto.randomUUID(),
			sessionId: session.id,
			memberId,
			intended,
			baseVersion: entries.find((e) => e.memberId === memberId)?.version ?? 0
		}
	]);
	expect(result.result).toBe('applied');
}

const summary = () => payerSummary(database.db, owner, family);
const live = async () =>
	(await summary()).bills.filter((b) => b.total !== 0).map((b) => [b.serviceFrom, b.kind, b.total]);
const perClass = (startDate: string, memberIds = [kidId], packageId = 'junior') => ({
	kind: 'per_class' as const,
	packageId,
	memberIds,
	startDate
});
const monthly = (startDate: string, memberIds = [kidId], packageId = 'junior') => ({
	...perClass(startDate, memberIds, packageId),
	kind: 'monthly' as const
});
async function booksBalance() {
	const [row] = await database.db
		.select({
			off: sql<number>`coalesce(sum(${journalLine.debitPaise} - ${journalLine.creditPaise}),0)::int`
		})
		.from(journalLine);
	expect(row.off).toBe(0);
}

describe('prices shown when choosing a plan', () => {
	it('quotes the chosen date in both directions and refuses an outdated price', async () => {
		await setPackagePrice(
			database,
			owner,
			{
				packageId: 'junior',
				effectiveFrom: '2026-06-01',
				perClassPaise: 4000,
				monthlyPaise: 90000
			},
			'2026-05-01'
		);
		const quote = async (date: string) =>
			(await planPrices(database.db, date)).find((p) => p.packageId === 'junior');
		expect(await quote('2026-06-01')).toMatchObject({ perClassPaise: 4000, monthlyPaise: 90000 });
		expect(await quote('2026-05-31')).toMatchObject({ perClassPaise: 3000, monthlyPaise: 80000 });
		const plan = monthly('2026-06-01');
		await expect(startPlan(database, owner, { ...plan, quotedPaise: 80000 })).rejects.toEqual(
			new RuleError('plan_price_changed', 'packageId')
		);
		await startPlan(database, owner, { ...plan, quotedPaise: 90000 });
		expect(await live()).toEqual([['2026-06-01', 'month', 90000]]);
	});
});

describe('coming without a plan', () => {
	it('charges nothing and asks the owner to set up a plan', async () => {
		await came(kidId, '2026-06-01');
		await came(kidId, '2026-06-02');
		expect((await summary()).bills).toEqual([]);
		expect(await membershipsOf(database.db, kidId)).toEqual([]);
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([
			{ memberId: kidId, fullName: 'Kiran Test', dates: ['2026-06-01', '2026-06-02'] }
		]);
		// It isn't mixed up with visits after a month ran out.
		expect(await openRenewalReviews(database.db, owner)).toEqual([]);
		const { entries } = await openRoster(database, owner, batchId, '2026-06-02');
		expect(entries.find((e) => e.memberId === kidId)?.renewal).toBe('no_plan');
	});

	it('tells the owner once per person, not once per class', async () => {
		await came(kidId, '2026-06-01');
		const first = (await listNotifications(database.db, owner, '2026-06-02')).items;
		await came(kidId, '2026-06-02');
		const second = (await listNotifications(database.db, owner, '2026-06-02')).items;
		expect(first).toMatchObject([{ kind: 'no_plan', name: 'Kiran Test', count: 1 }]);
		expect(second).toMatchObject([{ kind: 'no_plan', count: 2 }]);
		expect(second[0].key).toBe(first[0].key);
	});

	it('withdraws the question when the visit is undone, and asks again if they did come', async () => {
		await came(kidId, '2026-06-01');
		await came(kidId, '2026-06-01', 'absent');
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([]);
		await came(kidId, '2026-06-01');
		expect(await visitsWithoutPlan(database.db, owner)).toHaveLength(1);
	});

	it('charges the classes already attended once a per-class plan is set up', async () => {
		await came(kidId, '2026-06-01');
		await came(kidId, '2026-06-02');
		await came(kidId, '2026-06-03');
		await startPlan(database, owner, perClass('2026-06-02'));
		expect(await live()).toEqual([
			['2026-06-02', 'day', 3000],
			['2026-06-03', 'day', 3000]
		]);
		// The day before the plan still needs an answer.
		expect((await visitsWithoutPlan(database.db, owner))[0].dates).toEqual(['2026-06-01']);
	});

	it('is covered by a monthly plan set up from the first visit', async () => {
		await came(kidId, '2026-06-01');
		await startPlan(database, owner, monthly('2026-06-01'));
		expect(await live()).toEqual([['2026-06-01', 'month', 80000]]);
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([]);
	});

	it('can be let go, with a reason, by an owner only', async () => {
		await came(kidId, '2026-06-01');
		await expect(
			waiveVisitsWithoutPlan(database, owner, kidId, ['2026-06-01'], ' ')
		).rejects.toEqual(new RuleError('reason_required', 'reason'));
		await expect(
			waiveVisitsWithoutPlan(database, instructor, kidId, ['2026-06-01'], 'Trial')
		).rejects.toBeInstanceOf(ForbiddenError);
		await waiveVisitsWithoutPlan(database, owner, kidId, ['2026-06-01'], 'Trial class');
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([]);
		await came(kidId, '2026-06-02');
		expect((await visitsWithoutPlan(database.db, owner))[0].dates).toEqual(['2026-06-02']);
	});

	it('lets go only the visits the owner was shown', async () => {
		await came(kidId, '2026-06-01');
		await came(kidId, '2026-06-02');
		await waiveVisitsWithoutPlan(database, owner, kidId, ['2026-06-01'], 'Trial class');
		expect((await visitsWithoutPlan(database.db, owner))[0].dates).toEqual(['2026-06-02']);
		await expect(
			waiveVisitsWithoutPlan(database, owner, kidId, ['2026-06-01'], 'Again')
		).rejects.toEqual(new RuleError('already_resolved'));
	});

	it('lets nothing go when one of the visits is in a locked month', async () => {
		await came(kidId, '2026-05-29');
		await came(kidId, '2026-06-01');
		await lockMonth(database, owner, '2026-05');
		await expect(
			waiveVisitsWithoutPlan(database, owner, kidId, ['2026-05-29', '2026-06-01'], 'Trial')
		).rejects.toEqual(new RuleError('month_locked'));
		expect((await visitsWithoutPlan(database.db, owner))[0].dates).toHaveLength(2);
		await waiveVisitsWithoutPlan(database, owner, kidId, ['2026-06-01'], 'Trial');
	});
});

describe('single classes later covered by a month', () => {
	it.each(['renew_from_expiry', 'restart'] as const)(
		'settles both siblings on %s',
		async (decision) => {
			await startPlan(
				database,
				owner,
				monthly('2026-05-01', [kidId, siblingId], 'junior_siblings')
			);
			await came(kidId, '2026-06-02');
			await came(siblingId, '2026-06-02');
			for (const review of await openRenewalReviews(database.db, owner)) {
				await resolveRenewal(database, owner, review.id, { decision: 'charge_once' });
			}
			await recordPayment(database, owner, {
				opId: crypto.randomUUID(),
				party: family,
				receivedOn: '2026-06-02',
				cashPaise: 146000,
				upiPaise: 0
			});
			await came(kidId, '2026-06-01');
			const [review] = await openRenewalReviews(database.db, owner);
			await resolveRenewal(database, owner, review.id, { decision });
			expect((await summary()).due).toBe(134000);
			const singles = await database.db
				.select()
				.from(renewalReview)
				.where(eq(renewalReview.decision, 'charge_once'));
			expect(singles).toEqual([]);
			await came(siblingId, '2026-06-02', 'absent');
			await came(siblingId, '2026-06-02');
			expect(await live()).toEqual([
				['2026-05-01', 'month', 140000],
				['2026-06-01', 'month', 140000]
			]);
			await booksBalance();
		}
	);

	it('ignores an old charge decision even if it survived the renewal', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-06-01'));
		await database.db.insert(renewalReview).values({
			membershipId: id,
			memberId: kidId,
			date: '2026-06-02',
			status: 'resolved',
			decision: 'charge_once'
		});
		await came(kidId, '2026-06-02');
		expect(await live()).toEqual([['2026-06-01', 'month', 80000]]);
	});

	it('corrects a locked visit in the open month of the restart', async () => {
		await startPlan(database, owner, monthly('2026-04-01'));
		await came(kidId, '2026-06-02');
		const [single] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, single.id, { decision: 'charge_once' });
		await lockMonth(database, owner, '2026-06');
		await came(kidId, '2026-05-25');
		const [restart] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, restart.id, { decision: 'restart' });
		expect(await balanceOf(database.db, 'fee_income', { upTo: '2026-05-31' })).toBe(-157000);
		expect(await balanceOf(database.db, 'fee_income')).toBe(-160000);
		await booksBalance();
	});

	it('never shows an advance before the money for it came in', async () => {
		await startPlan(database, owner, monthly('2026-04-01'));
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: '2026-04-01',
			cashPaise: 80000,
			upiPaise: 0
		});
		await came(kidId, '2026-06-02');
		const [single] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, single.id, { decision: 'charge_once' });
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: '2026-06-02',
			cashPaise: 3000,
			upiPaise: 0
		});
		await lockMonth(database, owner, '2026-06');
		await came(kidId, '2026-05-25');
		const [restart] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, restart.id, { decision: 'restart' });
		const advances = (upTo: string) =>
			balanceOf(database.db, 'customer_advances', { party: family, upTo });
		expect(await advances('2026-05-31')).toBe(0);
		expect(await advances('2026-06-30')).toBe(0);
		expect((await summary()).due).toBe(77000);
		await booksBalance();
	});

	it('keeps the visit in the locked books when changing to a covering plan', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-04-01'));
		await came(kidId, '2026-06-02');
		const [single] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, single.id, { decision: 'charge_once' });
		await lockMonth(database, owner, '2026-06');
		await changePlan(database, owner, id, monthly('2026-05-25'));
		expect(await live()).toEqual([
			['2026-04-01', 'month', 80000],
			['2026-05-25', 'month', 80000]
		]);
		expect(await balanceOf(database.db, 'fee_income', { upTo: '2026-05-31' })).toBe(-157000);
		await booksBalance();
	});

	it('takes off a visit on an ended plan when a new month covers it', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-05-01'));
		await came(kidId, '2026-06-02');
		const [review] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, review.id, { decision: 'charge_once' });
		await endMembership(database, owner, id, '2026-06-02');
		await startPlan(database, owner, monthly('2026-06-02'));
		expect(await live()).toEqual([
			['2026-05-01', 'month', 80000],
			['2026-06-02', 'month', 80000]
		]);
	});
});

describe('changing a plan', () => {
	it('refuses when the fees it takes off are no longer the ones shown', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-05-25'));
		await came(kidId, '2026-06-01');
		const shown = await planChangeEffect(database.db, owner, id, '2026-06-01');
		await came(kidId, '2026-06-02');
		await expect(
			changePlan(database, owner, id, monthly('2026-06-01'), JSON.stringify(shown))
		).rejects.toEqual(new RuleError('plan_fees_changed'));
		expect(await membershipsOf(database.db, kidId)).toHaveLength(1);
		const now = await planChangeEffect(database.db, owner, id, '2026-06-01');
		await changePlan(database, owner, id, monthly('2026-06-01'), JSON.stringify(now));
		expect(await live()).toEqual([['2026-06-01', 'month', 80000]]);
	});

	it('shows what comes off after two rounds of questions, also for two people', async () => {
		const first = await startPlan(database, owner, monthly('2026-05-01'));
		const { id } = await changePlan(database, owner, first.id, perClass('2026-05-25'));
		await came(kidId, '2026-05-29');
		await came(kidId, '2026-06-01');

		let shown!: Awaited<ReturnType<typeof planChangeEffect>>;
		const rounds = await countRounds(async () => {
			shown = await planChangeEffect(database.db, owner, id, '2026-05-20', {
				memberIds: [kidId, siblingId],
				kind: 'monthly'
			});
		});
		expect(rounds).toBe(2);
		// The start reaches back past the day the first plan ended, so that one is in it too.
		expect(shown).toMatchObject({ endedOn: null, classCount: 2, classPaise: 6000 });
	});

	it('refuses a stale stop after a replacement', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-05-01'));
		await changePlan(database, owner, id, monthly('2026-06-01'));
		await expect(endMembership(database, owner, id, '2026-06-10')).rejects.toEqual(
			new RuleError('plan_already_ended', 'endedOn')
		);
		const [, old] = await membershipsOf(database.db, kidId);
		expect(old.endedOn).toBe('2026-06-01');
	});

	it('ends once at paid expiry and still allows a change before then', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-06-01'));
		await Promise.all([
			endMembership(database, owner, id, '2026-06-10'),
			endMembership(database, owner, id, '2026-06-11')
		]);
		const ends = await database.db
			.select()
			.from(auditEvent)
			.where(eq(auditEvent.action, 'membership.end'));
		expect(ends).toHaveLength(1);
		await changePlan(database, owner, id, perClass('2026-06-15'));
		const [, old] = await membershipsOf(database.db, kidId);
		expect(old.endedOn).toBe('2026-06-15');
	});

	it('moves from per class to monthly from a day, taking the later class fees off', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-05-25'));
		for (const day of ['2026-05-29', '2026-06-01', '2026-06-02', '2026-06-03']) {
			await came(kidId, day);
		}
		expect(await planChangeEffect(database.db, owner, id, '2026-06-01')).toEqual({
			endedOn: null,
			months: [],
			classCount: 3,
			classPaise: 9000
		});
		await changePlan(database, owner, id, monthly('2026-06-01'));
		expect(await live()).toEqual([
			['2026-05-29', 'day', 3000],
			['2026-06-01', 'month', 80000]
		]);
		expect((await summary()).bills.filter((b) => b.total === 0).map((b) => b.state)).toEqual([
			'cancelled',
			'cancelled',
			'cancelled'
		]);
		// Later classes that month cost nothing extra.
		await came(kidId, '2026-06-04');
		expect((await summary()).due).toBe(83000);
		await booksBalance();
	});

	it('uses what was already paid on the old fees for the new plan', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		await came(kidId, '2026-06-01');
		await came(kidId, '2026-06-02');
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: '2026-06-02',
			cashPaise: 6000,
			upiPaise: 0
		});
		await changePlan(database, owner, id, monthly('2026-06-01'));
		const after = await summary();
		expect([after.due, after.credit]).toEqual([74000, 0]);
		await booksBalance();
	});

	it('corrects the rate of the month that is running, leaving earlier months alone', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-05-01'));
		const again = await changePlan(database, owner, id, monthly('2026-06-01'));
		await changePlan(database, owner, again.id, {
			...monthly('2026-06-01'),
			customRatePaise: 70000
		});
		expect(await live()).toEqual([
			['2026-05-01', 'month', 80000],
			['2026-06-01', 'month', 70000]
		]);
	});

	it('moves a month that was started on the wrong day, earlier or later', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-06-01'));
		expect((await planChangeEffect(database.db, owner, id, '2026-06-05')).months).toEqual([
			{ from: '2026-06-01', to: '2026-07-01', amountPaise: 80000 }
		]);
		const later = await changePlan(database, owner, id, monthly('2026-06-05'));
		expect(await live()).toEqual([['2026-06-05', 'month', 80000]]);
		await changePlan(database, owner, later.id, monthly('2026-05-28'));
		expect(await live()).toEqual([['2026-05-28', 'month', 80000]]);
	});

	it('asks about classes a month had covered before the change', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-06-01'));
		await came(kidId, '2026-06-02');
		await changePlan(database, owner, id, monthly('2026-06-05'));
		expect(await openRenewalReviews(database.db, owner)).toMatchObject([
			{ memberId: kidId, date: '2026-06-02' }
		]);
	});

	it('goes from monthly to per class, charging the classes since', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-06-01'));
		await came(kidId, '2026-06-01');
		await came(kidId, '2026-06-02');
		await changePlan(database, owner, id, perClass('2026-06-01'));
		expect(await live()).toEqual([
			['2026-06-01', 'day', 3000],
			['2026-06-02', 'day', 3000]
		]);
	});

	it('asks for a new plan for a partner who is left out', async () => {
		const { id } = await startPlan(
			database,
			owner,
			perClass('2026-06-01', [kidId, siblingId], 'junior_siblings')
		);
		await came(kidId, '2026-06-01');
		await came(siblingId, '2026-06-01');
		expect(await live()).toEqual([['2026-06-01', 'day', 6000]]);
		await changePlan(database, owner, id, perClass('2026-06-01'));
		expect(await live()).toEqual([['2026-06-01', 'day', 3000]]);
		expect((await visitsWithoutPlan(database.db, owner)).map((v) => v.fullName)).toEqual([
			'Sibling Test'
		]);
	});

	it('changes nothing when it is refused', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		await came(kidId, '2026-06-01');
		await expect(
			changePlan(database, instructor, id, monthly('2026-06-01'))
		).rejects.toBeInstanceOf(ForbiddenError);
		await expect(
			changePlan(database, owner, id, monthly('2026-06-01', [kidId], 'senior'))
		).rejects.toEqual(new RuleError('package_category_mismatch', 'packageId'));
		await lockMonth(database, owner, '2026-06');
		await expect(changePlan(database, owner, id, monthly('2026-06-01'))).rejects.toEqual(
			new RuleError('month_locked', 'startDate')
		);
		expect(await live()).toEqual([['2026-06-01', 'day', 3000]]);
	});

	it('refuses a second save of the same change', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		await changePlan(database, owner, id, monthly('2026-06-01'));
		await expect(changePlan(database, owner, id, monthly('2026-06-01'))).rejects.toEqual(
			new RuleError('plan_already_ended', 'startDate')
		);
		expect(await live()).toEqual([['2026-06-01', 'month', 80000]]);
	});
});

describe('changing a plan around earlier decisions', () => {
	it('never renews a replaced plan into the new one, but can charge or waive the class', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-06-01'));
		await came(kidId, '2026-06-02');
		await changePlan(database, owner, id, monthly('2026-06-05'));
		const [review] = await openRenewalReviews(database.db, owner);
		expect(review.planEnded).toBe(true);
		for (const decision of ['restart', 'renew_from_expiry'] as const) {
			await expect(resolveRenewal(database, owner, review.id, { decision })).rejects.toEqual(
				new RuleError('plan_replaced', 'decision')
			);
		}
		await resolveRenewal(database, owner, review.id, { decision: 'charge_once' });
		expect(await live()).toEqual([
			['2026-06-02', 'visit', 3000],
			['2026-06-05', 'month', 80000]
		]);
	});

	it('asks again about a visit whose renewal is taken off', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-05-01'));
		await came(kidId, '2026-06-02');
		const [review] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, review.id, { decision: 'restart' });
		await changePlan(database, owner, id, monthly('2026-06-10'));
		expect(await openRenewalReviews(database.db, owner)).toMatchObject([
			{ memberId: kidId, date: '2026-06-02' }
		]);
	});

	it('never charges visits that were let go, also when only a partner’s was', async () => {
		await came(kidId, '2026-06-01');
		await came(siblingId, '2026-06-01');
		await waiveVisitsWithoutPlan(database, owner, kidId, ['2026-06-01'], 'Trial class');
		const { id } = await startPlan(
			database,
			owner,
			perClass('2026-06-01', [kidId, siblingId], 'junior_siblings')
		);
		expect(await live()).toEqual([['2026-06-01', 'day', 3000]]);
		await changePlan(database, owner, id, perClass('2026-06-01'));
		expect(await live()).toEqual([]);
	});

	it('refuses to start or end a plan inside a locked month', async () => {
		await lockMonth(database, owner, '2026-05');
		await expect(startPlan(database, owner, perClass('2026-05-10'))).rejects.toEqual(
			new RuleError('month_locked', 'startDate')
		);
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		await lockMonth(database, owner, '2026-06');
		await expect(endMembership(database, owner, id, '2026-06-20')).rejects.toEqual(
			new RuleError('month_locked', 'endedOn')
		);
	});

	it('shows a joining partner’s own class fee that comes off too', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		const own = await startPlan(database, owner, perClass('2026-06-01', [siblingId]));
		await came(siblingId, '2026-06-02');
		await endMembership(database, owner, own.id, '2026-06-02');
		const both = [kidId, siblingId];
		expect(
			await planChangeEffect(database.db, owner, id, '2026-06-02', perClass('2026-06-02'))
		).toMatchObject({
			classCount: 0
		});
		expect(
			await planChangeEffect(database.db, owner, id, '2026-06-02', perClass('2026-06-02', both))
		).toMatchObject({
			classCount: 1,
			classPaise: 3000
		});
	});

	it('shows a joining partner’s single class that comes off too', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		const own = await startPlan(database, owner, monthly('2026-05-01', [siblingId]));
		await came(siblingId, '2026-06-03');
		const [review] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, review.id, { decision: 'charge_once' });
		await endMembership(database, owner, own.id, '2026-06-03');
		const next = perClass('2026-06-03', [kidId, siblingId], 'junior_siblings');
		const shown = await planChangeEffect(database.db, owner, id, '2026-06-03', next);
		expect(shown).toMatchObject({ classCount: 1, classPaise: 3000 });
		await changePlan(database, owner, id, next, JSON.stringify(shown));
		await booksBalance();
	});

	it('refuses a replacement when the old plan was stopped meanwhile', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-05-25'));
		const shown = JSON.stringify(await planChangeEffect(database.db, owner, id, '2026-06-02'));
		await came(kidId, '2026-06-02');
		await endMembership(database, owner, id, '2026-06-02');
		await expect(startPlan(database, owner, monthly('2026-06-02'), { id, shown })).rejects.toEqual(
			new RuleError('plan_fees_changed')
		);
		const now = await planChangeEffect(database.db, owner, id, '2026-06-02');
		expect(now).toMatchObject({ endedOn: '2026-06-02', classCount: 1, classPaise: 3000 });
		await startPlan(database, owner, monthly('2026-06-02'), { id, shown: JSON.stringify(now) });
		expect(await live()).toEqual([['2026-06-02', 'month', 80000]]);
	});

	it('refuses to change a plan from inside a locked month, even with no fees there', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		await lockMonth(database, owner, '2026-06');
		await expect(changePlan(database, owner, id, perClass('2026-06-10'))).rejects.toEqual(
			new RuleError('month_locked', 'startDate')
		);
		expect(await membershipsOf(database.db, kidId)).toHaveLength(1);
	});

	it('changes a month that began in a locked month, correcting it in the open one', async () => {
		const { id } = await startPlan(database, owner, monthly('2026-05-20'));
		await lockMonth(database, owner, '2026-05');
		await changePlan(database, owner, id, monthly('2026-06-05'));
		expect(await live()).toEqual([['2026-06-05', 'month', 80000]]);
		// May's income stays as it was locked; June takes it off and adds the new month.
		expect(await balanceOf(database.db, 'fee_income', { upTo: '2026-05-31' })).toBe(-80000);
		expect(await balanceOf(database.db, 'fee_income')).toBe(-80000);
		await booksBalance();
	});

	it('forgets a plan that was replaced before it ever ran', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-08-10'));
		const moved = await changePlan(database, owner, id, perClass('2026-08-01'));
		const { current, past } = splitPlans(await membershipsOf(database.db, kidId), '2026-06-15');
		expect(current?.id).toBe(moved.id);
		expect(past).toEqual([]);
		// So the plan can be changed again.
		await changePlan(database, owner, current!.id, monthly('2026-08-05'));
	});

	it('charges a class marked during the change to whichever plan ends up covering it', async () => {
		const { id } = await startPlan(database, owner, perClass('2026-06-01'));
		await openRoster(database, owner, batchId, '2026-06-02');
		const pause = () => new Promise((resolve) => setTimeout(resolve, 1500));
		// Hold the plan so the change is halfway through when the class is marked.
		const work: Promise<unknown>[] = [];
		await database.transaction(async (tx) => {
			await tx.select().from(membership).where(eq(membership.id, id)).for('update');
			work.push(
				changePlan(database, owner, id, { ...perClass('2026-06-01'), customRatePaise: 2500 })
			);
			await pause();
			work.push(came(kidId, '2026-06-02'));
			await pause();
		});
		await Promise.all(work);
		expect(await live()).toEqual([['2026-06-02', 'day', 2500]]);
		await booksBalance();
	});
});

describe('switching plans on a day already charged', () => {
	const day = '2026-06-01';

	it('takes the class fee off, and puts money paid on it towards the new month', async () => {
		const old = await startPlan(database, owner, perClass('2026-05-01'));
		await came(kidId, day);
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: day,
			cashPaise: 3000,
			upiPaise: 0
		});
		await endMembership(database, owner, old.id, day);
		expect(await live()).toEqual([[day, 'day', 3000]]);
		await startPlan(database, owner, monthly(day));
		const charged = await live();
		expect(charged).toHaveLength(1);
		expect(charged[0][1]).toBe('month');
		const summary = await payerSummary(database.db, owner, family);
		expect(summary.credit).toBe(0);
		expect(summary.due).toBe(Number(charged[0][2]) - 3000);
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([]);
		await booksBalance();
	});

	it('charges once when the new plan is per class too', async () => {
		const old = await startPlan(database, owner, perClass('2026-05-01'));
		await came(kidId, day);
		await endMembership(database, owner, old.id, day);
		await startPlan(database, owner, { ...perClass(day), customRatePaise: 2500 });
		expect(await live()).toEqual([[day, 'day', 2500]]);
	});

	it('charges once after a class charged on its own on an expired month', async () => {
		const old = await startPlan(database, owner, monthly('2026-05-01'));
		await came(kidId, '2026-06-02');
		const [single] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, single.id, { decision: 'charge_once' });
		await endMembership(database, owner, old.id, '2026-06-02');
		await startPlan(database, owner, { ...perClass('2026-06-02'), customRatePaise: 2500 });
		expect((await live()).slice(1)).toEqual([['2026-06-02', 'day', 2500]]);
		await booksBalance();
	});

	it('stops asking about a class the new per-class plan charges', async () => {
		const old = await startPlan(database, owner, monthly('2026-05-01'));
		await came(kidId, '2026-06-02');
		await endMembership(database, owner, old.id, '2026-06-02');
		await startPlan(database, owner, perClass('2026-06-02'));
		expect(await openRenewalReviews(database.db, owner)).toEqual([]);
		expect((await live()).slice(1)).toEqual([['2026-06-02', 'day', 3000]]);
	});

	it('never takes someone back who moved to a plan that has ended too', async () => {
		const pair = await startPlan(database, owner, {
			...perClass('2026-05-01'),
			packageId: 'junior_siblings',
			memberIds: [kidId, siblingId]
		});
		await came(kidId, day);
		await came(siblingId, day);
		await endMembership(database, owner, pair.id, day);
		const own = await startPlan(database, owner, { ...perClass(day), customRatePaise: 2500 });
		await endMembership(database, owner, own.id, day);
		await came(siblingId, day, 'absent');
		expect(await live()).toEqual([[day, 'day', 2500]]);
		await booksBalance();
	});

	it('puts a joining sibling’s paid class towards the plan they are added to', async () => {
		const own = await startPlan(database, owner, perClass('2026-05-01', [siblingId]));
		await came(siblingId, day);
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: day,
			cashPaise: 3000,
			upiPaise: 0
		});
		await endMembership(database, owner, own.id, day);
		const old = await startPlan(database, owner, perClass('2026-05-01'));
		await changePlan(database, owner, old.id, monthly(day, [kidId, siblingId], 'junior_siblings'));
		const { due, credit } = await summary();
		expect({ due, credit }).toEqual({ due: 137000, credit: 0 });
		await booksBalance();
	});

	it('still takes the fee off when the visit is undone after the plan ended', async () => {
		const old = await startPlan(database, owner, perClass('2026-05-01'));
		await came(kidId, day);
		await endMembership(database, owner, old.id, day);
		await came(kidId, day, 'absent');
		expect(await live()).toEqual([]);
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([]);
		await booksBalance();
	});

	it('leaves the partner of a pair their own class when only one moves on', async () => {
		const old = await startPlan(database, owner, {
			...perClass('2026-05-01'),
			packageId: 'junior_siblings',
			memberIds: [kidId, siblingId]
		});
		await came(kidId, day);
		await came(siblingId, day);
		await endMembership(database, owner, old.id, day);
		await startPlan(database, owner, monthly(day));
		expect((await live()).filter(([, kind]) => kind === 'day')).toEqual([[day, 'day', 3000]]);
		expect(await visitsWithoutPlan(database.db, owner)).toEqual([]);
		await booksBalance();
	});
});

describe('correcting past attendance on the class list', () => {
	it('lets an owner add someone who has stopped coming since', async () => {
		await startPlan(database, owner, perClass('2026-06-01'));
		await setMemberStatus(database, owner, kidId, 'inactive');
		await came(kidId, '2026-06-01');
		expect(await live()).toEqual([['2026-06-01', 'day', 3000]]);
	});
});
