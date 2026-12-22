import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { syntheticLedger } from '#lib/import/testing.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import {
	expense,
	importRow,
	member,
	memberGuardian,
	membership,
	membershipMember,
	membershipPeriod,
	payment
} from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { ForbiddenError, RuleError } from './errors';
import {
	applyImport,
	decideImport,
	importOverview,
	reconcileImport,
	setImportBatches,
	stageImport
} from './imports';
import { registerMember } from './members';
import { seedPackages } from './packages';
import { createBatch } from './schedule';

const database = testDatabase();
let owner: Actor;
let morning: string;
let evening: string;

const TARA = 'member:junior:TARA SINGH';
const VEER = 'member:junior:VEER SINGH';

const batch = (name: string) => ({
	name,
	capacity: null,
	eligibility: 'all' as const,
	activeFrom: '2026-01-01',
	weekdays: [1, 2, 3, 4, 5, 6],
	startTime: '06:00',
	endTime: '07:00',
	instructorUserId: null
});

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	await seedPackages(database.db, '2026-01-01');
	morning = (await createBatch(database, owner, batch('Morning'))).id;
	evening = (await createBatch(database, owner, batch('Evening'))).id;
});

type Cells = Record<string, unknown>;

/** The synthetic workbook, with Tara's contact row changed. */
function ledger(change: (tara: Cells) => void) {
	const workbook = syntheticLedger();
	for (const sheet of workbook.sheets) {
		for (const row of sheet.rows) {
			const cells = row.cells as Cells;
			if (cells.H === 'Singh@Example.test') change(cells);
		}
	}
	return workbook;
}

// Tara has two parents on file, so nobody can tell whose the email is: most tests leave it out.
const stage = (workbook = ledger((tara) => delete tara.H)) =>
	stageImport(database, owner, {
		fileName: 'Yoga Ledger.xlsx',
		fingerprint: 'abc123',
		workbook
	});

/** Junior ₹800 and senior ₹1,000 a month: Tara's ₹1,000 in April differs from the price. */
async function decideAll() {
	await decideImport(database, owner, { key: `month:${TARA}:2026-04`, choice: 'receipt' });
	await decideImport(database, owner, { key: `month:${TARA}:2026-05`, choice: 'price' });
	await decideImport(database, owner, { key: `month:${VEER}:2026-05`, choice: 'owed' });
}

async function applyAll(runId: string) {
	let result;
	do result = await applyImport(database, owner, runId, 2);
	while (result.remaining > 0 && result.done > 0);
	return result;
}

describe('staging the workbook', () => {
	it('keeps every row with its sheet and row number, and lists the questions', async () => {
		const run = await stage();
		const rows = await database.db.select().from(importRow).where(eq(importRow.runId, run.id));
		const expected = syntheticLedger().sheets.reduce((s, sh) => s + sh.rows.length, 0);
		expect(rows).toHaveLength(expected);
		expect(rows.find((r) => r.sheet === 'Receipts' && r.row === 9)?.values).toMatchObject({
			F: 'Tara Singh',
			G: 1000
		});

		const overview = await importOverview(database.db, owner, run.id);
		expect(overview.seenBefore).toBe(false);
		expect(overview.summary).toMatchObject({ newMembers: 3, receipts: 3, expenses: 1 });
		expect(overview.issues.map((i) => i.key)).toEqual(
			expect.arrayContaining([`month:${TARA}:2026-04`, `month:${VEER}:2026-05`])
		);
		expect((await importOverview(database.db, owner, (await stage()).id)).seenBefore).toBe(true);
	});

	it('is for owners only', async () => {
		const teacher = await createUserWithRole(database, 'instructor');
		await expect(
			stageImport(database, teacher, { fileName: 'x', fingerprint: 'x', workbook: { sheets: [] } })
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('applying the import', () => {
	it('needs the default batches first', async () => {
		const run = await stage();
		await expect(applyImport(database, owner, run.id)).rejects.toEqual(
			new RuleError('import_needs_batches')
		);
	});

	it('creates members, families, plans, payments and expenses as decided', async () => {
		const run = await stage();
		await setImportBatches(database, owner, run.id, {
			juniorBatchId: evening,
			seniorBatchId: morning
		});
		await decideAll();
		const result = await applyAll(run.id);
		expect(result).toMatchObject({ remaining: 0, failures: [] });

		const people = await database.db.select().from(member);
		const byName = (n: string) => people.find((p) => p.fullName === n)!;
		expect(people.map((p) => p.fullName).sort()).toEqual(['Kavya Rao', 'Tara Singh', 'Veer Singh']);
		// Siblings share the family; their parents are guardians.
		expect(byName('Tara Singh').familyId).toBeTruthy();
		expect(byName('Veer Singh').familyId).toBe(byName('Tara Singh').familyId);
		expect(byName('Tara Singh').defaultBatchId).toBe(evening);
		const guardians = await database.db
			.select()
			.from(memberGuardian)
			.where(eq(memberGuardian.memberId, byName('Tara Singh').id));
		expect(guardians.map((g) => g.relation).sort()).toEqual(['father', 'mother']);
		expect(byName('Kavya Rao').status).toBe('inactive');

		const periods = await database.db
			.select({
				from: membershipPeriod.from,
				to: membershipPeriod.to,
				amount: membershipPeriod.amountPaise,
				endedOn: membership.endedOn
			})
			.from(membershipPeriod)
			.innerJoin(membership, eq(membership.id, membershipPeriod.membershipId))
			.innerJoin(membershipMember, eq(membershipMember.membershipId, membership.id))
			.where(eq(membershipMember.memberId, byName('Tara Singh').id))
			.orderBy(membershipPeriod.from);
		expect(periods).toEqual([
			{ from: '2026-04-10', to: '2026-05-10', amount: 100000, endedOn: '2026-06-10' },
			{ from: '2026-05-10', to: '2026-06-10', amount: 80000, endedOn: '2026-06-10' }
		]);

		const payments = await database.db.select().from(payment);
		expect(payments.map((p) => p.totalPaise).sort((a, b) => a - b)).toEqual([
			50000, 100000, 100000
		]);
		expect(new Set(payments.map((p) => p.party))).toEqual(
			new Set([`family:${byName('Tara Singh').familyId}`])
		);
		const expenses = await database.db.select().from(expense);
		expect(expenses).toEqual([expect.objectContaining({ amountPaise: 500000, method: 'bank' })]);
	});

	it.each([
		['email', () => syntheticLedger(), 'kid_email_guardian_unknown'],
		[
			'email (only one parent complete)',
			() => ledger((tara) => delete tara.F),
			'kid_email_guardian_unknown'
		],
		['phone', () => ledger((tara) => (delete tara.H, delete tara.C)), 'kid_phone_without_guardian']
	])('stops on a kid whose %s can’t be matched to a guardian', async (_, workbook, code) => {
		const run = await stage(workbook());
		await setImportBatches(database, owner, run.id, {
			juniorBatchId: evening,
			seniorBatchId: morning
		});
		await decideAll();
		const result = await applyAll(run.id);
		expect(result.failures).toContainEqual({ key: TARA, code });
		const people = await database.db.select().from(member);
		expect(people.map((p) => p.fullName)).not.toContain('Tara Singh');
	});

	it('never makes anything twice, even from a second upload of the same workbook', async () => {
		const run = await stage();
		const settings = { juniorBatchId: evening, seniorBatchId: morning };
		await setImportBatches(database, owner, run.id, settings);
		await decideAll();
		await applyAll(run.id);
		const count = async () => ({
			members: (await database.db.select().from(member)).length,
			plans: (await database.db.select().from(membership)).length,
			periods: (await database.db.select().from(membershipPeriod)).length,
			payments: (await database.db.select().from(payment)).length,
			expenses: (await database.db.select().from(expense)).length
		});
		const before = await count();

		expect(await applyImport(database, owner, run.id)).toMatchObject({ done: 0, remaining: 0 });
		const again = await stage();
		await setImportBatches(database, owner, again.id, settings);
		expect(await applyAll(again.id)).toMatchObject({ remaining: 0 });
		expect(await count()).toEqual(before);
		expect((await importOverview(database.db, owner, again.id)).summary).toMatchObject({
			newMembers: 0
		});
	});

	it('leaves undecided rows out and says so', async () => {
		const run = await stage();
		await setImportBatches(database, owner, run.id, {
			juniorBatchId: evening,
			seniorBatchId: morning
		});
		await applyAll(run.id);
		// Every paid month is waiting for an answer, so no plans yet; people and money still come in.
		expect(await database.db.select().from(membership)).toHaveLength(0);
		expect(await database.db.select().from(member)).toHaveLength(3);
		expect(await database.db.select().from(payment)).toHaveLength(3);
		const overview = await importOverview(database.db, owner, run.id);
		expect(overview.open).toBeGreaterThan(0);
	});
});

describe('answering in stages and applying twice at once', () => {
	const settings = () => ({ juniorBatchId: evening, seniorBatchId: morning });

	it('keeps a plan open while a month waits, and extends it once answered', async () => {
		const run = await stage();
		await setImportBatches(database, owner, run.id, settings());
		await decideImport(database, owner, { key: `month:${TARA}:2026-04`, choice: 'receipt' });
		await applyAll(run.id);
		let [plan] = await database.db.select().from(membership);
		expect(plan.endedOn).toBeNull();

		await decideImport(database, owner, { key: `month:${TARA}:2026-05`, choice: 'price' });
		await applyAll(run.id);
		[plan] = await database.db.select().from(membership);
		const periods = await database.db
			.select({ to: membershipPeriod.to })
			.from(membershipPeriod)
			.where(eq(membershipPeriod.membershipId, plan.id));
		expect(periods.map((p) => p.to).sort()).toEqual(['2026-05-10', '2026-06-10']);
		expect(plan.endedOn).toBe('2026-06-10');
	});

	it('creates nothing twice when two owners press Bring in together', async () => {
		const run = await stage();
		await setImportBatches(database, owner, run.id, settings());
		await decideAll();
		const results = await Promise.all([
			applyImport(database, owner, run.id, 50),
			applyImport(database, owner, run.id, 50)
		]);
		expect(results.flatMap((r) => r.failures)).toEqual([]);
		expect(await database.db.select().from(member)).toHaveLength(3);
		expect(await database.db.select().from(payment)).toHaveLength(3);
		expect(await database.db.select().from(membershipPeriod)).toHaveLength(3);
	});

	it('puts a new sibling in the family of a brother already in the app', async () => {
		const tara = await registerMember(database, owner, {
			fullName: 'Tara Singh',
			phone: null,
			joiningDate: '2026-04-10',
			category: 'junior',
			defaultBatchId: evening,
			family: { kind: 'new', name: 'Singh' },
			guardians: [{ name: 'Arjun Singh', phone: '9811111111', relation: 'father' }]
		});
		const run = await stage();
		await setImportBatches(database, owner, run.id, settings());
		await applyAll(run.id);
		const people = await database.db.select().from(member);
		const family = (name: string) => people.find((p) => p.fullName === name)!.familyId;
		expect(people.filter((p) => p.fullName === 'Tara Singh').map((p) => p.id)).toEqual([tara.id]);
		expect(family('Veer Singh')).toBe(family('Tara Singh'));
	});
});

describe('checking against Excel', () => {
	it('compares each month’s cash, UPI and expenses with the Ledger sheet', async () => {
		const run = await stage();
		await setImportBatches(database, owner, run.id, {
			juniorBatchId: evening,
			seniorBatchId: morning
		});
		await decideAll();
		await applyAll(run.id);
		const check = await reconcileImport(database.db, owner, run.id);
		expect(check.months).toEqual([
			{
				month: '2026-04',
				excel: { cash: 100000, upi: 0, expenses: 500000 },
				receiptsSheet: { cash: 100000, upi: 0 },
				app: { cash: 100000, upi: 0, expenses: 500000 }
			},
			{
				month: '2026-05',
				excel: { cash: 0, upi: 150000, expenses: 0 },
				receiptsSheet: { cash: 0, upi: 150000 },
				app: { cash: 0, upi: 150000, expenses: 0 }
			}
		]);
		expect(check.paidMonths).toEqual({ excel: 3, imported: 3 });
	});
});
