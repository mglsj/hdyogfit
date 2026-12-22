import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { applyMarks, openRoster } from './attendance';
import { moneyDashboard, studioOverview } from './dashboard';
import { ForbiddenError } from './errors';
import { recordExpense, recordMoneyMovement } from './finance';
import { createMembership } from './memberships';
import { registerMember } from './members';
import { seedPackages } from './packages';
import { recordPayment, refundCredit } from './payments';
import { addCalendarException, createBatch } from './schedule';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let morningId: string;
let meeraId: string;
let family: string;

const TODAY = '2026-06-15';

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner', 'Asha');
	await seedPackages(database.db, '2026-01-01');
	morningId = (
		await createBatch(database, owner, {
			name: 'Morning',
			capacity: null,
			eligibility: 'all',
			activeFrom: '2026-01-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '05:45',
			endTime: '06:45',
			instructorUserId: null
		})
	).id;
	meeraId = (
		await registerMember(database, owner, {
			fullName: 'Meera Mehta',
			phone: '9111111111',
			joiningDate: '2026-01-01',
			category: 'senior',
			defaultBatchId: morningId,
			family: { kind: 'new', name: 'Mehta' },
			guardians: []
		})
	).id;
	const row = await database.db.query.member.findFirst({ where: (m, { eq }) => eq(m.id, meeraId) });
	family = `family:${row!.familyId}`;
});

async function present(date: string) {
	const roster = await openRoster(database, owner, morningId, date);
	await applyMarks(
		database,
		owner,
		date,
		[
			{
				opId: crypto.randomUUID(),
				sessionId: roster.session.id,
				memberId: meeraId,
				intended: 'present',
				baseVersion: 0
			}
		],
		TODAY
	);
}

describe('studio dashboard', () => {
	it('welcomes back someone who came this week after more than a month away', async () => {
		await present('2026-04-06');
		await present('2026-06-13');
		const overview = await studioOverview(database.db, owner, TODAY);
		expect(overview.returning).toEqual([
			expect.objectContaining({
				fullName: 'Meera Mehta',
				backOn: '2026-06-13',
				lastBefore: '2026-04-06'
			})
		]);
	});

	it('does not count regulars as returning', async () => {
		await present('2026-06-06');
		await present('2026-06-13');
		expect((await studioOverview(database.db, owner, TODAY)).returning).toEqual([]);
	});

	it('shows how far the attendance of each class today has got', async () => {
		const marking = async () =>
			(await studioOverview(database.db, owner, TODAY)).classes[0].marking;
		expect(await marking()).toEqual({ finished: false, present: 0, marked: 0 });
		await present(TODAY);
		expect(await marking()).toEqual({ finished: false, present: 1, marked: 1 });
	});

	it('shows holidays and class changes for the coming week', async () => {
		await addCalendarException(database, owner, {
			date: '2026-06-18',
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		await addCalendarException(database, owner, {
			date: '2026-06-30',
			batchId: morningId,
			kind: 'cancelled',
			reason: null
		});
		const overview = await studioOverview(database.db, owner, TODAY);
		expect(overview.calendarChanges).toEqual([
			expect.objectContaining({
				date: '2026-06-18',
				kind: 'holiday',
				reason: 'Festival',
				batchName: null
			})
		]);
	});
});

describe('money dashboard', () => {
	it('shows this month’s collections, surplus, capital and a six-month trend', async () => {
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [meeraId],
			startDate: '2026-06-01'
		});
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: '2026-06-02',
			cashPaise: 60000,
			upiPaise: 20000
		});
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: '2026-03-20',
			cashPaise: 5000,
			upiPaise: 0
		});
		await recordExpense(database, owner, {
			spentOn: '2026-06-05',
			category: 'expense:rent',
			amountPaise: 30000,
			method: 'bank'
		});
		await recordMoneyMovement(database, owner, {
			kind: 'investment',
			date: '2026-06-01',
			amountPaise: 500000,
			method: 'bank',
			ownerUserId: owner.userId
		});

		const money = await moneyDashboard(database.db, owner, TODAY);
		expect(money.month).toMatchObject({
			collectedCash: 60000,
			collectedUpi: 20000,
			expenses: 30000,
			surplus: 50000,
			invested: 500000,
			dues: 15000
		});
		expect(money.trend.map((t) => t.month)).toEqual([
			'2026-01',
			'2026-02',
			'2026-03',
			'2026-04',
			'2026-05',
			'2026-06'
		]);
		expect(money.trend.map((t) => [t.collected, t.expenses])).toEqual([
			[0, 0],
			[0, 0],
			[5000, 0],
			[0, 0],
			[0, 0],
			[80000, 30000]
		]);
		expect(money.renewals.map((r) => [r.fullName, r.renewsOn])).toEqual([
			['Meera Mehta', '2026-07-01']
		]);
	});

	it('is for owners only', async () => {
		const instructor = await createUserWithRole(database, 'instructor');
		await expect(moneyDashboard(database.db, instructor, TODAY)).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});
});

describe('money dashboard review fixes', () => {
	it('takes refunds out of the cash surplus, as the monthly ledger does', async () => {
		await recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			receivedOn: '2026-06-02',
			cashPaise: 60000,
			upiPaise: 0
		});
		await refundCredit(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			amountPaise: 10000,
			method: 'cash',
			date: '2026-06-05',
			reason: 'Moved away'
		});
		const money = await moneyDashboard(database.db, owner, TODAY);
		expect(money.month).toMatchObject({ collected: 60000, refunds: 10000, surplus: 50000 });
		expect(money.trend.at(-1)!.surplus).toBe(money.month.surplus);
	});
});
