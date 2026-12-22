import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { family as familyTable, member as memberTable } from '../db/schema';

import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { applyMarks, openRoster } from './attendance';
import { createMembership, endMembership } from './memberships';
import { registerMember, type RegisterMemberInput } from './members';
import { seedPackages } from './packages';
import { createBatch } from './schedule';
import { ForbiddenError } from './errors';

import { recordPayment } from './payments';
import { changePlan, startPlan } from './plans';
import { recordExpense, recordMoneyMovement } from './finance';
import {
	annualMatrix,
	attendanceRegister,
	capitalRegister,
	dayBook,
	duesRegister,
	expenseRegister,
	membershipRegister,
	monthlyLedger,
	paymentsRegister
} from './reports';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;
let morningId: string;
let eveningId: string;
let parentId: string;
let childId: string;
let family: string;

const MONDAY = '2026-06-01';

const batch = (name: string, startTime: string, endTime: string) => ({
	name,
	capacity: null,
	eligibility: 'all' as const,
	activeFrom: '2026-01-01',
	weekdays: [1, 2, 3, 4, 5, 6],
	startTime,
	endTime,
	instructorUserId: null
});

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
	await seedPackages(database.db, '2026-01-01');
	morningId = (await createBatch(database, owner, batch('Morning', '05:45', '06:45'))).id;
	eveningId = (await createBatch(database, owner, batch('Evening', '17:00', '18:00'))).id;
	const base: RegisterMemberInput = {
		fullName: 'Meera Mehta',
		phone: '9111111111',
		joiningDate: '2026-01-01',
		category: 'senior',
		defaultBatchId: morningId,
		family: { kind: 'new', name: 'Mehta' },
		guardians: []
	};
	parentId = (await registerMember(database, owner, base)).id;
	const parentFamily = await database.db.query.member.findFirst({
		where: (m, { eq }) => eq(m.id, parentId)
	});
	family = `family:${parentFamily!.familyId}`;
	childId = (
		await registerMember(database, owner, {
			...base,
			fullName: 'Arjun Mehta',
			category: 'junior',
			phone: null,
			defaultBatchId: eveningId,
			family: { kind: 'existing', familyId: parentFamily!.familyId! },
			guardians: [{ guardianMemberId: parentId, relation: 'mother' }]
		})
	).id;
});

const pay = (cash: number, upi = 0, extra: Partial<Parameters<typeof recordPayment>[2]> = {}) =>
	recordPayment(database, owner, {
		opId: crypto.randomUUID(),
		party: family,
		receivedOn: MONDAY,
		cashPaise: cash,
		upiPaise: upi,
		...extra
	});

async function monthlyPlans() {
	// Arjun on a ₹500 junior rate from 1 May, Meera on ₹1,000 senior from 10 May.
	await createMembership(database, owner, {
		kind: 'monthly',
		packageId: 'junior',
		memberIds: [childId],
		startDate: '2026-05-01',
		customRatePaise: 50000
	});
	await createMembership(database, owner, {
		kind: 'monthly',
		packageId: 'senior',
		memberIds: [parentId],
		startDate: '2026-05-10'
	});
}

const TODAY = '2026-06-15';

describe('annual fee matrix', () => {
	it('shows paid, part paid, break and upcoming months as the Excel sheet did', async () => {
		await monthlyPlans();
		await pay(70000, 50000, { receivedOn: '2026-05-12' });
		const matrix = await annualMatrix(database.db, owner, { fy: '2026-27' }, TODAY);
		expect(matrix.months[0]).toBe('2026-04');
		const row = (name: string) => matrix.rows.find((r) => r.fullName === name)!;
		const states = (name: string) =>
			row(name)
				.cells.slice(0, 4)
				.map((c) => c.state);
		expect(states('Arjun Mehta')).toEqual(['break', 'paid', 'upcoming', 'upcoming']);
		expect(states('Meera Mehta')).toEqual(['break', 'partial', 'upcoming', 'upcoming']);
		expect(row('Meera Mehta').cells[1]).toMatchObject({
			billed: 100000,
			paid: 70000,
			date: '2026-05-10'
		});
		expect(matrix.totals[1]).toEqual({
			month: '2026-05',
			billed: 150000,
			paid: 120000,
			due: 30000
		});
		expect(matrix.grand).toEqual({ billed: 150000, paid: 120000, due: 30000 });
	});

	it('filters juniors and seniors separately', async () => {
		await monthlyPlans();
		const juniors = await annualMatrix(
			database.db,
			owner,
			{ fy: '2026-27', category: 'junior' },
			TODAY
		);
		expect(juniors.rows.map((r) => r.fullName)).toEqual(['Arjun Mehta']);
		expect(juniors.grand.billed).toBe(50000);
	});

	it('shows a shared bill on both rows but counts it once', async () => {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-01-01'
		});
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [
			{
				opId: crypto.randomUUID(),
				sessionId: morning.session.id,
				memberId: parentId,
				intended: 'present',
				baseVersion: 0
			},
			{
				opId: crypto.randomUUID(),
				sessionId: evening.session.id,
				memberId: childId,
				intended: 'present',
				baseVersion: 0
			}
		]);
		const matrix = await annualMatrix(database.db, owner, { fy: '2026-27' }, TODAY);
		const june = matrix.rows.map((r) => r.cells[2]);
		expect(june.map((c) => [c.state, c.billed])).toEqual([
			['due', 7000],
			['due', 7000]
		]);
		expect(june[0].bills[0]).toMatchObject({ shared: true, total: 7000 });
		expect(matrix.totals[2].billed).toBe(7000);
	});

	it('is for owners only', async () => {
		await expect(annualMatrix(database.db, instructor, { fy: '2026-27' })).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});
});

describe('registers', () => {
	it('lists receipts with their cash and UPI parts, filtered by method', async () => {
		await pay(30000, 0, { receivedOn: '2026-06-01' });
		await pay(0, 20000, { receivedOn: '2026-06-02' });
		const all = await paymentsRegister(database.db, owner, {
			from: '2026-06-01',
			to: '2026-06-30'
		});
		expect(all.map((p) => [p.receiptNumber, p.payer, p.cash, p.upi])).toEqual([
			['HYF/2026-27/0001', 'Mehta family', 30000, 0],
			['HYF/2026-27/0002', 'Mehta family', 0, 20000]
		]);
		const upi = await paymentsRegister(database.db, owner, { method: 'upi' });
		expect(upi.map((p) => p.total)).toEqual([20000]);
		const firstDay = await paymentsRegister(database.db, owner, { to: '2026-06-01' });
		expect(firstDay).toHaveLength(1);
	});

	it('keeps a day book and a monthly ledger with the operating surplus', async () => {
		await recordMoneyMovement(database, owner, {
			opId: crypto.randomUUID(),
			kind: 'opening',
			date: '2026-04-01',
			amountPaise: 100000,
			method: 'cash'
		});
		await pay(30000, 20000, { receivedOn: '2026-06-01' });
		await recordExpense(database, owner, {
			opId: crypto.randomUUID(),
			spentOn: '2026-06-03',
			category: 'expense:rent',
			amountPaise: 15000,
			method: 'cash'
		});
		await recordMoneyMovement(database, owner, {
			opId: crypto.randomUUID(),
			kind: 'deposit',
			date: '2026-06-04',
			amountPaise: 10000
		});

		const book = await dayBook(database.db, owner, { from: '2026-06-01', to: '2026-06-30' });
		expect(book.opening).toBe(100000);
		expect(book.rows).toEqual([
			{ date: '2026-06-01', received: 50000, paidOut: 0, net: 50000, balance: 150000 },
			{ date: '2026-06-03', received: 0, paidOut: 15000, net: -15000, balance: 135000 }
		]);

		const ledger = await monthlyLedger(database.db, owner, '2026-27');
		expect(ledger[2]).toEqual({
			month: '2026-06',
			cash: 30000,
			upi: 20000,
			collected: 50000,
			expenses: 15000,
			refunds: 0,
			surplus: 35000,
			cumulative: 35000
		});
		expect(ledger[0].collected).toBe(0);

		const expenses = await expenseRegister(database.db, owner, { method: 'cash' });
		expect(expenses.map((e) => [e.spentOn, e.code, e.amount])).toEqual([
			['2026-06-03', 'expense:rent', 15000]
		]);
		const capital = await capitalRegister(database.db, owner, {});
		expect(capital.map((c) => c.kind)).toEqual(['opening', 'deposit']);
	});

	it('lists who owes from their oldest unpaid bill', async () => {
		await monthlyPlans();
		await pay(50000);
		const dues = await duesRegister(database.db, owner);
		expect(dues).toEqual([
			{
				party: family,
				payer: 'Mehta family',
				members: expect.stringContaining('Meera Mehta'),
				bills: 1,
				oldest: '2026-05-10',
				due: 100000
			}
		]);
	});

	it('counts classes attended and plans by package', async () => {
		await monthlyPlans();
		const morning = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [
			{
				opId: crypto.randomUUID(),
				sessionId: morning.session.id,
				memberId: parentId,
				intended: 'present',
				baseVersion: 0
			}
		]);
		const seniors = await attendanceRegister(database.db, owner, {
			from: '2026-06-01',
			to: '2026-06-30',
			category: 'senior'
		});
		expect(seniors.map((r) => [r.fullName, r.present, r.lastPresent])).toEqual([
			['Meera Mehta', 1, MONDAY]
		]);
		const plans = await membershipRegister(database.db, owner, { packageId: 'junior' });
		expect(plans.map((p) => [p.members, p.customRate, p.running])).toEqual([
			['Arjun Mehta', 50000, true]
		]);
	});
});

describe('review fixes', () => {
	it('keeps the payer name printed on the receipt after a family is renamed', async () => {
		await pay(30000, 0, { receivedOn: '2026-06-01' });
		await database.db.update(familyTable).set({ name: 'Renamed' });
		const rows = await paymentsRegister(database.db, owner, {});
		expect(rows.map((r) => r.payer)).toEqual(['Mehta family']);
	});

	it('keeps past attendance of members who have since left', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [
			{
				opId: crypto.randomUUID(),
				sessionId: morning.session.id,
				memberId: parentId,
				intended: 'present',
				baseVersion: 0
			}
		]);
		await database.db
			.update(memberTable)
			.set({ status: 'inactive' })
			.where(eq(memberTable.id, parentId));
		const rows = await attendanceRegister(database.db, owner, {
			from: '2026-06-01',
			to: '2026-06-30',
			category: 'senior'
		});
		expect(rows.map((r) => [r.fullName, r.present])).toEqual([['Meera Mehta', 1]]);
	});

	it('lists only plans that ran during the chosen period', async () => {
		await monthlyPlans();
		const before = await membershipRegister(database.db, owner, {
			from: '2025-04-01',
			to: '2026-03-31'
		});
		expect(before).toEqual([]);
		const during = await membershipRegister(database.db, owner, {
			from: '2026-04-01',
			to: '2027-03-31'
		});
		expect(during).toHaveLength(2);
	});

	it('matches group and batch against the same person on a shared plan', async () => {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-01-01'
		});
		// Meera is a senior in the morning, Arjun a junior in the evening.
		expect(
			await membershipRegister(database.db, owner, { category: 'junior', batchId: morningId })
		).toEqual([]);
		expect(
			await membershipRegister(database.db, owner, { category: 'junior', batchId: eveningId })
		).toHaveLength(1);
	});

	it('stops showing upcoming months after a plan’s scheduled end', async () => {
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-05-10'
		});
		const plan = await database.db.query.membership.findFirst();
		await endMembership(database, owner, plan!.id, '2026-05-20');
		const matrix = await annualMatrix(database.db, owner, { fy: '2026-27' }, '2026-05-20');
		const meera = matrix.rows.find((r) => r.fullName === 'Meera Mehta')!;
		expect(meera.cells.slice(1, 4).map((c) => c.state)).toEqual(['due', 'upcoming', null]);
	});

	it('leaves out fees and plans that were taken back by a plan change', async () => {
		const monthly = (memberId: string, packageId: string, startDate: string) => ({
			kind: 'monthly' as const,
			packageId,
			memberIds: [memberId],
			startDate
		});
		const may = await startPlan(database, owner, monthly(parentId, 'senior', '2026-05-10'));
		await changePlan(database, owner, may.id, monthly(parentId, 'senior', '2026-06-05'));
		const later = await startPlan(database, owner, monthly(childId, 'junior', '2026-09-10'));
		await changePlan(database, owner, later.id, {
			...monthly(childId, 'junior', '2026-08-10'),
			kind: 'per_class'
		});
		const { rows } = await annualMatrix(database.db, owner, { fy: '2026-27' }, TODAY);
		const cells = (name: string) => rows.find((r) => r.fullName === name)!.cells;
		// May's fee was taken off, so May isn't paid; June has the new one.
		expect(cells('Meera Mehta')[1]).toMatchObject({ state: 'break', date: null, bills: [] });
		expect(cells('Meera Mehta')[2].state).toBe('due');
		expect(cells('Arjun Mehta')[5].state).toBe(null);
		const plans = await membershipRegister(database.db, owner, { category: 'junior' });
		expect(plans.map((p) => p.startDate)).toEqual(['2026-08-10']);
	});
});
