import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { ForbiddenError, RuleError } from './errors';
import { assertOpen, balanceOf } from './ledger';
import {
	dueReminders,
	lockMonth,
	moneySummary,
	recordExpense,
	recordMoneyMovement,
	reverseExpense,
	saveReminder
} from './finance';
import { applyMarks, openRoster } from './attendance';
import { createBatch } from './schedule';
import { registerMember } from './members';
import { seedPackages } from './packages';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner', 'Asha');
	instructor = await createUserWithRole(database, 'instructor');
});

describe('money moving', () => {
	it('a ₹3,000 cash deposit changes cash and bank, not revenue', async () => {
		await recordMoneyMovement(database, owner, {
			kind: 'opening',
			date: '2026-04-01',
			amountPaise: 500000,
			method: 'cash'
		});
		await recordMoneyMovement(database, owner, {
			kind: 'deposit',
			date: '2026-06-02',
			amountPaise: 300000
		});
		expect(await balanceOf(database.db, 'cash')).toBe(200000);
		expect(await balanceOf(database.db, 'bank')).toBe(300000);
		const june = await moneySummary(database.db, owner, '2026-06-01', '2026-07-01');
		expect(june.revenue).toBe(0);
		expect(june.cash).toBe(200000);
		expect(june.bank).toBe(300000);
		// Include earlier opening balances, exclude the deposit on the upper bound.
		const before = await moneySummary(database.db, owner, '2026-06-01', '2026-06-02');
		expect(before).toMatchObject({ cash: 500000, bank: 0, dues: 0, credit: 0 });
	});

	it('keeps each owner’s investment and withdrawals separate from expenses', async () => {
		await recordMoneyMovement(database, owner, {
			kind: 'investment',
			date: '2026-06-01',
			amountPaise: 1000000,
			method: 'bank',
			ownerUserId: owner.userId
		});
		await recordMoneyMovement(database, owner, {
			kind: 'withdrawal',
			date: '2026-06-20',
			amountPaise: 200000,
			method: 'cash',
			ownerUserId: owner.userId
		});
		const june = await moneySummary(database.db, owner, '2026-06-01', '2026-07-01');
		expect(june.expenses).toBe(0);
		expect(june.owners).toEqual([
			{ userId: owner.userId, name: 'Asha', invested: 1000000, withdrawn: 200000 }
		]);
		expect(june.cash).toBe(-200000);
	});

	it('refuses a movement without a valid amount, and refuses instructors', async () => {
		await expect(
			recordMoneyMovement(database, owner, { kind: 'deposit', date: '2026-06-01', amountPaise: 0 })
		).rejects.toEqual(new RuleError('invalid_amount', 'amountPaise'));
		await expect(
			recordMoneyMovement(database, instructor, {
				kind: 'deposit',
				date: '2026-06-01',
				amountPaise: 100
			})
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('expenses', () => {
	it('counts expenses by category and takes them from cash or bank', async () => {
		await recordExpense(database, owner, {
			spentOn: '2026-06-05',
			category: 'expense:rent',
			amountPaise: 1500000,
			method: 'bank',
			payee: 'Landlord'
		});
		await recordExpense(database, owner, {
			spentOn: '2026-06-09',
			category: 'expense:supplies',
			amountPaise: 45000,
			method: 'cash'
		});
		const june = await moneySummary(database.db, owner, '2026-06-01', '2026-07-01');
		expect(june.expenses).toBe(1545000);
		expect(june.byCategory.map((c) => [c.code, c.amount])).toEqual([
			['expense:rent', 1500000],
			['expense:supplies', 45000]
		]);
		expect(june.bank).toBe(-1500000);
	});

	it('corrects an expense by reversing it, with a reason', async () => {
		const spent = await recordExpense(database, owner, {
			spentOn: '2026-06-05',
			category: 'expense:other',
			amountPaise: 1000,
			method: 'cash'
		});
		await expect(reverseExpense(database, owner, spent.id, '', '2026-06-06')).rejects.toEqual(
			new RuleError('reason_required', 'reason')
		);
		await reverseExpense(database, owner, spent.id, 'Typed twice', '2026-06-06');
		expect((await moneySummary(database.db, owner, '2026-06-01', '2026-07-01')).expenses).toBe(0);
		await expect(reverseExpense(database, owner, spent.id, 'again', '2026-06-06')).rejects.toEqual(
			new RuleError('already_reversed')
		);
	});

	it('refuses expenses dated in a locked month', async () => {
		await lockMonth(database, owner, '2026-05');
		await expect(
			recordExpense(database, owner, {
				spentOn: '2026-05-31',
				category: 'expense:rent',
				amountPaise: 100,
				method: 'cash'
			})
		).rejects.toEqual(new RuleError('month_locked'));
	});

	it('reminds about monthly bills until that month’s one is recorded', async () => {
		const rent = await saveReminder(database, owner, {
			title: 'Rent',
			category: 'expense:rent',
			amountPaise: 1500000,
			dayOfMonth: 5
		});
		expect(await dueReminders(database.db, owner, '2026-06-04')).toEqual([]);
		expect((await dueReminders(database.db, owner, '2026-06-05')).map((r) => r.title)).toEqual([
			'Rent'
		]);
		await recordExpense(database, owner, {
			spentOn: '2026-06-05',
			category: 'expense:rent',
			amountPaise: 1500000,
			method: 'bank',
			reminderId: rent.id
		});
		expect(await dueReminders(database.db, owner, '2026-06-30')).toEqual([]);
		expect((await dueReminders(database.db, owner, '2026-07-06')).map((r) => r.title)).toEqual([
			'Rent'
		]);
	});
});

describe('locked months and attendance', () => {
	it('refuses ticks for a day in a locked month, so the phone stops retrying', async () => {
		await seedPackages(database.db, '2026-01-01');
		const batch = await createBatch(database, owner, {
			name: 'Morning',
			capacity: null,
			eligibility: 'all',
			activeFrom: '2026-01-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '06:00',
			endTime: '07:00',
			instructorUserId: null
		});
		const person = await registerMember(database, owner, {
			fullName: 'Ravi Kumar',
			phone: '9222222222',
			joiningDate: '2026-01-01',
			category: 'senior',
			defaultBatchId: batch.id,
			family: { kind: 'none' },
			guardians: []
		});
		const roster = await openRoster(database, owner, batch.id, '2026-05-04');
		await lockMonth(database, owner, '2026-05');
		const [result] = await applyMarks(
			database,
			owner,
			'2026-05-04',
			[
				{
					opId: crypto.randomUUID(),
					sessionId: roster.session.id,
					memberId: person.id,
					intended: 'present',
					baseVersion: 0
				}
			],
			'2026-06-10'
		);
		expect(result).toMatchObject({ result: 'rejected', detail: 'month_locked' });
	});
});

describe('review fixes', () => {
	it('serializes concurrent saves and refuses changed details from an owner', async () => {
		const expense = {
			opId: crypto.randomUUID(),
			spentOn: '2026-06-05',
			category: 'expense:rent',
			amountPaise: 1000,
			method: 'cash' as const
		};
		const spend = () => recordExpense(database, owner, expense);
		const [one, two] = await Promise.all([spend(), spend()]);
		expect(two).toEqual(one);
		await expect(recordExpense(database, owner, { ...expense, note: 'Changed' })).rejects.toEqual(
			new RuleError('request_used')
		);

		const movement = {
			opId: crypto.randomUUID(),
			date: '2026-06-05',
			kind: 'deposit' as const,
			amountPaise: 500
		};
		await expect(
			recordMoneyMovement(database, owner, { ...movement, opId: expense.opId })
		).rejects.toEqual(new RuleError('request_used'));
		const move = () => recordMoneyMovement(database, owner, movement);
		const [first, again] = await Promise.all([move(), move()]);
		expect(again).toEqual(first);
		await expect(
			recordMoneyMovement(database, owner, { ...movement, amountPaise: 800 })
		).rejects.toEqual(new RuleError('request_used'));
		expect(await balanceOf(database.db, 'bank')).toBe(500);
		expect(await balanceOf(database.db, 'cash')).toBe(-1500);
	});

	it('saves an expense and an owner movement once, however often the phone retries', async () => {
		const opId = crypto.randomUUID();
		const spend = () =>
			recordExpense(database, owner, {
				opId,
				spentOn: '2026-06-05',
				category: 'expense:rent',
				amountPaise: 1000,
				method: 'cash'
			});
		const first = await spend();
		expect((await spend()).id).toBe(first.id);
		const moveId = crypto.randomUUID();
		const deposit = () =>
			recordMoneyMovement(database, owner, {
				opId: moveId,
				kind: 'deposit',
				date: '2026-06-05',
				amountPaise: 500
			});
		await deposit();
		await deposit();
		expect(await balanceOf(database.db, 'bank')).toBe(500);
		expect(await balanceOf(database.db, 'cash')).toBe(-1500);
	});

	it('keeps Hindi-named expense kinds apart, and reuses a kind with the same name', async () => {
		const { addExpenseCategory } = await import('./finance');
		const cleaning = await addExpenseCategory(database, owner, { nameEn: 'सफाई' });
		const rent = await addExpenseCategory(database, owner, { nameEn: 'किराया भत्ता' });
		expect(cleaning).not.toBe(rent);
		expect(await addExpenseCategory(database, owner, { nameEn: 'सफाई' })).toBe(cleaning);
	});

	it('the database refuses journals without lines and lines moved out of a journal', async () => {
		const { journal, journalLine } = await import('../db/schema');
		const { postJournal } = await import('./ledger');
		await expect(
			database.transaction(async (tx) => {
				await tx.insert(journal).values({
					postingDate: '2026-06-01',
					kind: 'test',
					sourceType: 'test',
					sourceId: 'x'
				});
			})
		).rejects.toThrow();
		const a = await database.transaction((tx) =>
			postJournal(tx, owner, {
				date: '2026-06-01',
				kind: 'test',
				sourceType: 'test',
				sourceId: 'a',
				lines: [
					{ account: 'cash', debit: 100 },
					{ account: 'bank', credit: 100 }
				]
			})
		);
		const b = await database.transaction((tx) =>
			postJournal(tx, owner, {
				date: '2026-06-01',
				kind: 'test',
				sourceType: 'test',
				sourceId: 'b',
				lines: [
					{ account: 'cash', debit: 100 },
					{ account: 'bank', credit: 100 }
				]
			})
		);
		const { eq } = await import('drizzle-orm');
		const [line] = await database.db.select().from(journalLine).where(eq(journalLine.journalId, a));
		await expect(
			database.transaction(async (tx) => {
				await tx.update(journalLine).set({ journalId: b }).where(eq(journalLine.id, line.id));
			})
		).rejects.toThrow();
		await expect(
			database.transaction(async (tx) => {
				await tx.delete(journalLine).where(eq(journalLine.journalId, a));
			})
		).rejects.toThrow();
	});

	it('refuses to apply a held-back mark in a locked month', async () => {
		await seedPackages(database.db, '2026-01-01');
		const { attendanceReviews, resolveAttendanceReview } = await import('./attention');
		const batch = await createBatch(database, owner, {
			name: 'Morning',
			capacity: null,
			eligibility: 'all',
			activeFrom: '2026-01-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '06:00',
			endTime: '07:00',
			instructorUserId: null
		});
		const person = await registerMember(database, owner, {
			fullName: 'Ravi Kumar',
			phone: '9222222222',
			joiningDate: '2026-01-01',
			category: 'senior',
			defaultBatchId: batch.id,
			family: { kind: 'none' },
			guardians: []
		});
		const roster = await openRoster(database, owner, batch.id, '2026-05-04');
		const op = (intended: 'present' | 'absent') => ({
			opId: crypto.randomUUID(),
			sessionId: roster.session.id,
			memberId: person.id,
			intended,
			baseVersion: 0
		});
		await applyMarks(database, owner, '2026-05-04', [op('present')], '2026-05-04');
		const [held] = await applyMarks(database, owner, '2026-05-04', [op('absent')], '2026-05-04');
		expect(held.result).toBe('review');
		await lockMonth(database, owner, '2026-05');
		const [review] = await attendanceReviews(database.db, owner);
		await expect(resolveAttendanceReview(database, owner, review.id, 'apply')).rejects.toEqual(
			new RuleError('month_locked')
		);
	});
});

describe('locking a month while something is being saved', () => {
	const pause = () => new Promise((done) => setTimeout(done, 400));

	it('waits for what is being saved in that month, but not in others', async () => {
		let locked = false;
		let locking: Promise<void>;
		await database.transaction(async (tx) => {
			await assertOpen(tx, '2026-05-20');
			await lockMonth(database, owner, '2026-04');
			locking = lockMonth(database, owner, '2026-05').then(() => {
				locked = true;
			});
			await pause();
			expect(locked).toBe(false);
		});
		await locking!;
		expect(locked).toBe(true);
	});

	it('refuses what waited for the month to be locked', async () => {
		let saving: Promise<unknown>;
		await database.transaction(async (tx) => {
			await lockMonth({ ...database, transaction: (work) => work(tx) }, owner, '2026-05');
			saving = recordExpense(database, owner, {
				spentOn: '2026-05-10',
				category: 'expense:rent',
				amountPaise: 100,
				method: 'cash'
			}).catch((e: unknown) => e);
			await pause();
		});
		expect(await saving!).toEqual(new RuleError('month_locked'));
	});
});
