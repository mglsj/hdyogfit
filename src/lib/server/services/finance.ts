import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	expense,
	expenseReminder,
	journal,
	journalLine,
	ledgerAccount,
	moneyMovement,
	periodLock,
	userProfile
} from '../db/schema';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import { monthOf } from '#lib/domain/ledger.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { authorize, RuleError } from './errors';
import {
	assertOpen,
	holdMonth,
	ensureOwnerAccounts,
	lockOperation,
	postJournal,
	reverseJournal
} from './ledger';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Locks a month: nothing dated in it can be posted or changed until reopened. */
export async function lockMonth(database: Database, actor: Actor, month: string) {
	authorize(actor, 'billing.manage');
	if (!MONTH.test(month)) throw new RuleError('invalid_month', 'month');
	await database.transaction(async (tx) => {
		// Waits for whatever is being saved in this month, so its totals are final.
		await holdMonth(tx, month, 'lock');
		const [created] = await tx
			.insert(periodLock)
			.values({ month, lockedBy: actor.userId })
			.onConflictDoNothing()
			.returning();
		if (!created) return;
		await audit(tx, actor, { action: 'month.lock', entity: 'period_lock', entityId: month });
	});
}

/** Reopens a locked month for a correction; the reason is kept in the audit trail. */
export async function reopenMonth(database: Database, actor: Actor, month: string, reason: string) {
	authorize(actor, 'billing.manage');
	if (!reason.trim()) throw new RuleError('reason_required', 'reason');
	await database.transaction(async (tx) => {
		await holdMonth(tx, month, 'lock');
		const removed = await tx.delete(periodLock).where(eq(periodLock.month, month)).returning();
		if (!removed.length) throw new RuleError('month_not_locked');
		await audit(tx, actor, {
			action: 'month.reopen',
			entity: 'period_lock',
			entityId: month,
			reason: reason.trim()
		});
	});
}

// ─── Expenses ────────────────────────────────────────────────────────────────

export type ExpenseInput = {
	/** Made by the owner's device: a retried save returns the first expense. */
	opId?: string;
	spentOn: StudioDate;
	/** An expense account code, such as expense:rent. */
	category: string;
	amountPaise: number;
	method: 'cash' | 'bank';
	payee?: string | null;
	note?: string | null;
	reminderId?: string | null;
	/** A teacher's pay needs the month it is for (YYYY-MM). */
	teacherUserId?: string | null;
	forMonth?: string | null;
};

function assertAmount(amount: number) {
	if (!Number.isInteger(amount) || amount <= 0)
		throw new RuleError('invalid_amount', 'amountPaise');
}

export async function expenseCategories(db: Db) {
	return db
		.select({
			code: ledgerAccount.code,
			nameEn: ledgerAccount.nameEn,
			nameHi: ledgerAccount.nameHi
		})
		.from(ledgerAccount)
		.where(and(eq(ledgerAccount.kind, 'expense'), eq(ledgerAccount.active, true)))
		.orderBy(asc(ledgerAccount.nameEn));
}

/** Adds a new kind of expense (the same name in both languages unless given). */
export async function addExpenseCategory(
	database: Database,
	actor: Actor,
	input: { nameEn: string; nameHi?: string | null }
) {
	authorize(actor, 'billing.manage');
	const nameEn = input.nameEn.trim();
	if (!nameEn) throw new RuleError('name_required', 'nameEn');
	const nameHi = input.nameHi?.trim() || nameEn;
	return database.transaction(async (tx) => {
		// The same name (in either language) means the same kind: bring it back if it was hidden.
		const [existing] = await tx
			.select({ code: ledgerAccount.code })
			.from(ledgerAccount)
			.where(
				and(
					eq(ledgerAccount.kind, 'expense'),
					or(
						sql`lower(${ledgerAccount.nameEn}) = lower(${nameEn})`,
						sql`lower(${ledgerAccount.nameHi}) = lower(${nameHi})`
					)
				)
			);
		if (existing) {
			await tx
				.update(ledgerAccount)
				.set({ active: true })
				.where(eq(ledgerAccount.code, existing.code));
			await audit(tx, actor, {
				action: 'expense_category.add',
				entity: 'ledger_account',
				entityId: existing.code
			});
			return existing.code;
		}
		// Codes never come from the name alone, so two Hindi names can't end up as one kind.
		const slug = nameEn
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_|_$/g, '')
			.slice(0, 24);
		const code = `expense:${slug ? `${slug}_` : ''}${crypto.randomUUID().slice(0, 8)}`;
		await tx.insert(ledgerAccount).values({ code, nameEn, nameHi, kind: 'expense' });
		await audit(tx, actor, {
			action: 'expense_category.add',
			entity: 'ledger_account',
			entityId: code
		});
		return code;
	});
}

/** Whose pay an expense is, if it is a teacher's. */
async function payTeacher(tx: Db, input: ExpenseInput) {
	if (!input.teacherUserId) return null;
	if (!input.forMonth || !MONTH.test(input.forMonth))
		throw new RuleError('invalid_month', 'forMonth');
	const [found] = await tx
		.select({ userId: userProfile.userId, name: userProfile.displayName })
		.from(userProfile)
		.where(and(eq(userProfile.userId, input.teacherUserId), eq(userProfile.role, 'instructor')));
	if (!found) throw new RuleError('not_found', 'teacherUserId');
	return found;
}

export async function recordExpense(database: Database, actor: Actor, input: ExpenseInput) {
	authorize(actor, 'billing.manage');
	return database.transaction(async (tx) => {
		if (input.opId) await lockOperation(tx, input.opId, 'expense');
		const [category] = await tx
			.select({ id: ledgerAccount.id, kind: ledgerAccount.kind })
			.from(ledgerAccount)
			.where(eq(ledgerAccount.code, input.category));
		if (input.opId) {
			const [earlier] = await tx.select().from(expense).where(eq(expense.opId, input.opId));
			if (earlier) {
				const same =
					earlier.spentOn === input.spentOn &&
					earlier.accountId === category?.id &&
					earlier.reminderId === (input.reminderId ?? null) &&
					earlier.amountPaise === input.amountPaise &&
					earlier.method === input.method &&
					earlier.note === (input.note?.trim() || null) &&
					earlier.teacherUserId === (input.teacherUserId || null) &&
					(earlier.teacherUserId
						? earlier.forMonth === input.forMonth
						: earlier.payee === (input.payee?.trim() || null));
				if (!same) throw new RuleError('request_used');
				return earlier;
			}
		}
		assertAmount(input.amountPaise);
		if (category?.kind !== 'expense') throw new RuleError('unknown_category', 'category');
		await assertOpen(tx, input.spentOn);
		const teacher = await payTeacher(tx, input);
		// Pay always names the teacher it is linked to, so the books and their page agree.
		const payee = teacher?.name ?? (input.payee?.trim() || null);
		const [created] = await tx
			.insert(expense)
			.values({
				opId: input.opId ?? null,
				spentOn: input.spentOn,
				accountId: category.id,
				amountPaise: input.amountPaise,
				method: input.method,
				payee,
				note: input.note?.trim() || null,
				reminderId: input.reminderId ?? null,
				teacherUserId: teacher?.userId ?? null,
				forMonth: teacher ? input.forMonth : null,
				createdBy: actor.userId
			})
			.returning();
		const journalId = await postJournal(tx, actor, {
			date: input.spentOn,
			kind: 'expense',
			sourceType: 'expense',
			sourceId: created.id,
			memo: payee,
			lines: [
				{ account: input.category, debit: input.amountPaise },
				{ account: input.method, credit: input.amountPaise }
			]
		});
		const [saved] = await tx
			.update(expense)
			.set({ journalId })
			.where(eq(expense.id, created.id))
			.returning();
		await audit(tx, actor, {
			action: 'expense.record',
			entity: 'expense',
			entityId: created.id,
			data: { amount: input.amountPaise, category: input.category }
		});
		return saved;
	});
}

/** Takes back a wrong expense with a reversing entry (dated today). */
export async function reverseExpense(
	database: Database,
	actor: Actor,
	expenseId: string,
	reason: string,
	today: StudioDate = studioToday()
) {
	authorize(actor, 'billing.manage');
	if (!reason.trim()) throw new RuleError('reason_required', 'reason');
	await database.transaction(async (tx) => {
		const [found] = await tx.select().from(expense).where(eq(expense.id, expenseId)).for('update');
		if (!found) throw new RuleError('not_found');
		if (found.reversedAt) throw new RuleError('already_reversed');
		await reverseJournal(tx, actor, found.journalId!, today, reason.trim());
		await tx
			.update(expense)
			.set({ reversedAt: new Date(), reverseReason: reason.trim() })
			.where(eq(expense.id, expenseId));
		await audit(tx, actor, {
			action: 'expense.reverse',
			entity: 'expense',
			entityId: expenseId,
			reason: reason.trim()
		});
	});
}

export async function listExpenses(db: Db, actor: Actor, from: StudioDate, to: StudioDate) {
	authorize(actor, 'billing.manage');
	return db
		.select({
			id: expense.id,
			spentOn: expense.spentOn,
			amountPaise: expense.amountPaise,
			method: expense.method,
			payee: expense.payee,
			note: expense.note,
			forMonth: expense.forMonth,
			reversedAt: expense.reversedAt,
			category: ledgerAccount.code,
			nameEn: ledgerAccount.nameEn,
			nameHi: ledgerAccount.nameHi
		})
		.from(expense)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, expense.accountId))
		.where(and(gte(expense.spentOn, from), lt(expense.spentOn, to)))
		.orderBy(desc(expense.spentOn), desc(expense.createdAt));
}

// ─── Monthly reminders ───────────────────────────────────────────────────────

export async function saveReminder(
	database: Database,
	actor: Actor,
	input: {
		id?: string;
		title: string;
		category: string;
		amountPaise: number | null;
		dayOfMonth: number;
		active?: boolean;
	}
) {
	authorize(actor, 'billing.manage');
	if (!input.title.trim()) throw new RuleError('name_required', 'title');
	if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
		throw new RuleError('invalid_day', 'dayOfMonth');
	}
	if (input.amountPaise !== null) assertAmount(input.amountPaise);
	const [category] = await database.db
		.select({ id: ledgerAccount.id, kind: ledgerAccount.kind })
		.from(ledgerAccount)
		.where(eq(ledgerAccount.code, input.category));
	if (category?.kind !== 'expense') throw new RuleError('unknown_category', 'category');
	const values = {
		title: input.title.trim(),
		accountId: category.id,
		amountPaise: input.amountPaise,
		dayOfMonth: input.dayOfMonth,
		active: input.active ?? true
	};
	return database.transaction(async (tx) => {
		const [saved] = input.id
			? await tx
					.update(expenseReminder)
					.set(values)
					.where(eq(expenseReminder.id, input.id))
					.returning()
			: await tx.insert(expenseReminder).values(values).returning();
		if (!saved) throw new RuleError('not_found');
		await audit(tx, actor, {
			action: 'reminder.save',
			entity: 'expense_reminder',
			entityId: saved.id,
			data: { title: saved.title, amount: saved.amountPaise }
		});
		return saved;
	});
}

function daysInMonth(month: string) {
	const [y, m] = month.split('-').map(Number);
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Monthly bills whose day has come this month and that aren't recorded yet. */
export async function dueReminders(db: Db, actor: Actor, today: StudioDate = studioToday()) {
	authorize(actor, 'billing.manage');
	const month = monthOf(today);
	const day = Number(today.slice(8, 10));
	const reminders = await db
		.select({
			id: expenseReminder.id,
			title: expenseReminder.title,
			amountPaise: expenseReminder.amountPaise,
			dayOfMonth: expenseReminder.dayOfMonth,
			category: ledgerAccount.code
		})
		.from(expenseReminder)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, expenseReminder.accountId))
		.where(eq(expenseReminder.active, true))
		.orderBy(asc(expenseReminder.dayOfMonth));
	if (!reminders.length) return [];
	const done = await db
		.select({ reminderId: expense.reminderId })
		.from(expense)
		.where(
			and(
				inArray(
					expense.reminderId,
					reminders.map((r) => r.id)
				),
				isNull(expense.reversedAt),
				gte(expense.spentOn, `${month}-01`),
				lte(expense.spentOn, `${month}-${String(daysInMonth(month)).padStart(2, '0')}`)
			)
		);
	const recorded = new Set(done.map((d) => d.reminderId));
	return reminders.filter(
		(r) => Math.min(r.dayOfMonth, daysInMonth(month)) <= day && !recorded.has(r.id)
	);
}

// ─── Owner money, deposits and opening balances ──────────────────────────────

export type MovementInput = {
	/** Made by the owner's device: a retried save returns the first movement. */
	opId?: string;
	kind: 'investment' | 'withdrawal' | 'deposit' | 'cash_withdrawal' | 'opening';
	date: StudioDate;
	amountPaise: number;
	/** Where the money came in or went out (investment, withdrawal, opening). */
	method?: 'cash' | 'bank';
	ownerUserId?: string;
	note?: string | null;
};

export async function recordMoneyMovement(database: Database, actor: Actor, input: MovementInput) {
	authorize(actor, 'billing.manage');
	const method = input.method ?? 'cash';
	const storedMethod = input.kind === 'deposit' || input.kind === 'cash_withdrawal' ? null : method;
	return database.transaction(async (tx) => {
		if (input.opId) {
			await lockOperation(tx, input.opId, 'movement');
			const [earlier] = await tx
				.select()
				.from(moneyMovement)
				.where(eq(moneyMovement.opId, input.opId));
			if (earlier) {
				const same =
					earlier.kind === input.kind &&
					earlier.movedOn === input.date &&
					earlier.amountPaise === input.amountPaise &&
					earlier.method === storedMethod &&
					earlier.ownerUserId === (input.ownerUserId ?? null) &&
					earlier.note === (input.note?.trim() || null);
				if (!same) throw new RuleError('request_used');
				return earlier;
			}
		}
		assertAmount(input.amountPaise);
		const amount = input.amountPaise;
		let lines: { account: string; debit?: number; credit?: number }[];
		if (input.kind === 'investment' || input.kind === 'withdrawal') {
			if (!input.ownerUserId) throw new RuleError('owner_required', 'ownerUserId');
			const [owner] = await tx
				.select({ name: userProfile.displayName, role: userProfile.role })
				.from(userProfile)
				.where(eq(userProfile.userId, input.ownerUserId));
			if (owner?.role !== 'owner') throw new RuleError('owner_required', 'ownerUserId');
			await ensureOwnerAccounts(tx, input.ownerUserId, owner.name);
			lines =
				input.kind === 'investment'
					? [
							{ account: method, debit: amount },
							{ account: `capital:${input.ownerUserId}`, credit: amount }
						]
					: [
							{ account: `drawings:${input.ownerUserId}`, debit: amount },
							{ account: method, credit: amount }
						];
		} else if (input.kind === 'deposit') {
			lines = [
				{ account: 'bank', debit: amount },
				{ account: 'cash', credit: amount }
			];
		} else if (input.kind === 'cash_withdrawal') {
			lines = [
				{ account: 'cash', debit: amount },
				{ account: 'bank', credit: amount }
			];
		} else {
			lines = [
				{ account: method, debit: amount },
				{ account: 'opening_equity', credit: amount }
			];
		}
		const [created] = await tx
			.insert(moneyMovement)
			.values({
				opId: input.opId ?? null,
				kind: input.kind,
				movedOn: input.date,
				amountPaise: amount,
				method: storedMethod,
				ownerUserId: input.ownerUserId ?? null,
				note: input.note?.trim() || null,
				createdBy: actor.userId
			})
			.returning();
		const journalId = await postJournal(tx, actor, {
			date: input.date,
			kind: input.kind,
			sourceType: 'money_movement',
			sourceId: created.id,
			memo: input.note?.trim() || null,
			lines
		});
		const [saved] = await tx
			.update(moneyMovement)
			.set({ journalId })
			.where(eq(moneyMovement.id, created.id))
			.returning();
		await audit(tx, actor, {
			action: `money.${input.kind}`,
			entity: 'money_movement',
			entityId: created.id,
			data: { amount, method }
		});
		return saved;
	});
}

// ─── Reports ─────────────────────────────────────────────────────────────────

/**
 * The money picture for a range [from, to): fees earned, money collected, expenses by
 * category, owner money in and out; plus cash, bank, dues and credit as of the end.
 */
export async function moneySummary(db: Db, actor: Actor, from: StudioDate, to: StudioDate) {
	authorize(actor, 'billing.manage');
	const inRange = and(gte(journal.postingDate, from), lt(journal.postingDate, to));
	const [rows, balances] = await Promise.all([
		db
			.select({
				code: ledgerAccount.code,
				nameEn: ledgerAccount.nameEn,
				nameHi: ledgerAccount.nameHi,
				kind: ledgerAccount.kind,
				ownerUserId: ledgerAccount.ownerUserId,
				ownerName: userProfile.displayName,
				sourceType: journal.sourceType,
				debit: sql<number>`sum(${journalLine.debitPaise})::int`,
				credit: sql<number>`sum(${journalLine.creditPaise})::int`
			})
			.from(journalLine)
			.innerJoin(journal, eq(journal.id, journalLine.journalId))
			.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
			.leftJoin(userProfile, eq(userProfile.userId, ledgerAccount.ownerUserId))
			.where(inRange)
			.groupBy(
				ledgerAccount.code,
				ledgerAccount.nameEn,
				ledgerAccount.nameHi,
				ledgerAccount.kind,
				ledgerAccount.ownerUserId,
				userProfile.displayName,
				journal.sourceType
			),
		// Closing balances include earlier months. Read all four accounts in one scan.
		db
			.select({
				code: ledgerAccount.code,
				total: sql<number>`sum(${journalLine.debitPaise} - ${journalLine.creditPaise})::int`
			})
			.from(journalLine)
			.innerJoin(journal, eq(journal.id, journalLine.journalId))
			.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
			.where(
				and(
					lt(journal.postingDate, to),
					inArray(ledgerAccount.code, ['cash', 'bank', 'receivables', 'customer_advances'])
				)
			)
			.groupBy(ledgerAccount.code)
	]);
	const balance = (code: string) => balances.find((row) => row.code === code)?.total ?? 0;

	const net = (filter: (r: (typeof rows)[number]) => boolean) =>
		rows.filter(filter).reduce((s, r) => s + r.debit - r.credit, 0);

	const revenue = -net((r) => r.code === 'fee_income') || 0;
	const collected = net(
		(r) => (r.code === 'cash' || r.code === 'bank') && r.sourceType === 'payment'
	);
	const categories = new Map<
		string,
		{ code: string; nameEn: string; nameHi: string; amount: number }
	>();
	for (const r of rows.filter((r) => r.kind === 'expense')) {
		const entry = categories.get(r.code) ?? {
			code: r.code,
			nameEn: r.nameEn,
			nameHi: r.nameHi,
			amount: 0
		};
		entry.amount += r.debit - r.credit;
		categories.set(r.code, entry);
	}
	const byCategory = [...categories.values()]
		.filter((c) => c.amount !== 0)
		.sort((a, b) => b.amount - a.amount);
	const expenses = byCategory.reduce((s, c) => s + c.amount, 0);

	const ownerRows = rows.filter((r) => r.ownerUserId);
	const ownerIds = [...new Set(ownerRows.map((r) => r.ownerUserId!))];

	const owners = ownerIds.map((userId) => ({
		userId,
		name: ownerRows.find((r) => r.ownerUserId === userId)?.ownerName ?? '',
		invested: -net((r) => r.code === `capital:${userId}`) || 0,
		withdrawn: net((r) => r.code === `drawings:${userId}`)
	}));

	return {
		from,
		to,
		revenue,
		collected,
		collectedCash: net((r) => r.code === 'cash' && r.sourceType === 'payment'),
		collectedUpi: net((r) => r.code === 'bank' && r.sourceType === 'payment'),
		expenses,
		byCategory,
		profit: revenue - expenses,
		owners,
		cash: balance('cash'),
		bank: balance('bank'),
		dues: balance('receivables'),
		credit: 0 - balance('customer_advances') || 0
	};
}

export async function lockedMonths(db: Db) {
	return db.select().from(periodLock).orderBy(desc(periodLock.month));
}
