import { addMonthsAnchored } from '#lib/domain/billing.ts';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
	documentSequence,
	journal,
	journalLine,
	ledgerAccount,
	member,
	periodLock
} from '../db/schema';
import type { StudioDate } from '#lib/domain/calendar.ts';
import {
	documentNumber,
	financialYear,
	isBalanced,
	monthOf,
	type DocumentType
} from '#lib/domain/ledger.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { RuleError } from './errors';

/** The accounts every studio starts with (also seeded by the migration). */
export const CORE_ACCOUNTS = [
	{ code: 'cash', nameEn: 'Cash', nameHi: 'नकद', kind: 'asset' },
	{ code: 'bank', nameEn: 'Bank (UPI)', nameHi: 'बैंक (UPI)', kind: 'asset' },
	{ code: 'receivables', nameEn: 'Fees due', nameHi: 'बकाया फ़ीस', kind: 'asset' },
	{ code: 'fee_income', nameEn: 'Fee income', nameHi: 'फ़ीस आमदनी', kind: 'income' },
	{
		code: 'customer_advances',
		nameEn: 'Advances and credit',
		nameHi: 'एडवांस और जमा',
		kind: 'liability'
	},
	{ code: 'opening_equity', nameEn: 'Opening balances', nameHi: 'शुरुआती बैलेंस', kind: 'equity' },
	{ code: 'expense:rent', nameEn: 'Rent', nameHi: 'किराया', kind: 'expense' },
	{ code: 'expense:electricity', nameEn: 'Electricity', nameHi: 'बिजली', kind: 'expense' },
	{ code: 'expense:supplies', nameEn: 'Supplies', nameHi: 'सामान', kind: 'expense' },
	{ code: 'expense:maintenance', nameEn: 'Repairs and upkeep', nameHi: 'मरम्मत', kind: 'expense' },
	{ code: 'expense:other', nameEn: 'Other', nameHi: 'अन्य', kind: 'expense' }
] as const;

export async function seedLedgerAccounts(db: Db) {
	await db
		.insert(ledgerAccount)
		.values(CORE_ACCOUNTS.map((a) => ({ ...a })))
		.onConflictDoNothing();
}

// ─── Parties ─────────────────────────────────────────────────────────────────

/** Who owes or is owed: a family (when the member has one) or a single member. */
export type Party = string;

/** The payer for a member on their own: their family, or themselves. */
export async function partyOfMember(db: Db, memberId: string): Promise<Party> {
	const [found] = await db
		.select({ familyId: member.familyId })
		.from(member)
		.where(eq(member.id, memberId));
	if (!found) throw new RuleError('not_found');
	return found.familyId ? `family:${found.familyId}` : `member:${memberId}`;
}

// ─── Accounts, locks and numbers ─────────────────────────────────────────────

async function accountIdsFor(db: Db, codes: string[]) {
	const rows = await db
		.select({ id: ledgerAccount.id, code: ledgerAccount.code })
		.from(ledgerAccount)
		.where(inArray(ledgerAccount.code, codes));
	const ids = new Map(rows.map((r) => [r.code, r.id]));
	for (const code of codes) if (!ids.has(code)) throw new RuleError('unknown_account');
	return ids;
}

/** Capital and drawings accounts for an owner, created the first time they are used. */
export async function ensureOwnerAccounts(db: Db, ownerUserId: string, name: string) {
	await db
		.insert(ledgerAccount)
		.values([
			{
				code: `capital:${ownerUserId}`,
				nameEn: `Capital: ${name}`,
				nameHi: `पूँजी: ${name}`,
				kind: 'equity',
				ownerUserId
			},
			{
				code: `drawings:${ownerUserId}`,
				nameEn: `Drawings: ${name}`,
				nameHi: `निकासी: ${name}`,
				kind: 'equity',
				ownerUserId
			}
		])
		.onConflictDoNothing();
}

/** Take this before any row or payer lock, even when a retry changes payer. */
export async function lockOperation(
	db: Db,
	opId: string,
	kind: 'payment' | 'expense' | 'movement'
) {
	await db.execute(sql`select pg_advisory_xact_lock(1, hashtext(${opId}::uuid::text))`);
	const [used] = await db.select({ found: sql`1` }).from(sql`(
		select 1 from payment where op_id = ${opId} and ${kind} <> 'payment'
		union all select 1 from expense where op_id = ${opId} and ${kind} <> 'expense'
		union all select 1 from money_movement where op_id = ${opId} and ${kind} <> 'movement'
	) as other_request`);
	if (used) throw new RuleError('request_used');
}

export async function isLocked(db: Db, date: StudioDate) {
	const [found] = await db
		.select({ month: periodLock.month })
		.from(periodLock)
		.where(eq(periodLock.month, monthOf(date)));
	return Boolean(found);
}

/** Before relying on whether a month is locked, or changing it: holds it so until the end of `tx`. */
export async function holdMonth(tx: Db, month: string, reason: 'save' | 'lock') {
	const key = sql`hashtext(${'month:' + month})`;
	await tx.execute(
		reason === 'save'
			? sql`select pg_advisory_xact_lock_shared(${key})`
			: sql`select pg_advisory_xact_lock(${key})`
	);
}

/** For anything that saves: like `isLocked`, and the month can't be locked or reopened meanwhile. */
export async function lockedForSave(tx: Db, date: StudioDate) {
	await holdMonth(tx, monthOf(date), 'save');
	return isLocked(tx, date);
}

/** The day itself, or the first one after it whose month is not locked. */
export async function firstOpenDay(tx: Db, date: StudioDate) {
	while (await lockedForSave(tx, date)) date = addMonthsAnchored(`${date.slice(0, 7)}-01`, 1);
	return date;
}

/** Changes dated in a locked month are refused until an owner reopens it. */
export async function assertOpen(db: Db, date: StudioDate) {
	if (await lockedForSave(db, date)) throw new RuleError('month_locked');
}

/** The next bill or receipt number for the date's financial year, never reused. */
export async function nextDocumentNumber(db: Db, type: DocumentType, date: StudioDate) {
	const year = financialYear(date);
	const [row] = await db
		.insert(documentSequence)
		.values({ type, financialYear: year, last: 1 })
		.onConflictDoUpdate({
			target: [documentSequence.type, documentSequence.financialYear],
			set: { last: sql`${documentSequence.last} + 1` }
		})
		.returning({ last: documentSequence.last });
	return documentNumber(type, year, row.last);
}

// ─── Journals ────────────────────────────────────────────────────────────────

export type Line = { account: string; party?: string | null; debit?: number; credit?: number };

export type JournalInput = {
	date: StudioDate;
	kind: string;
	sourceType: string;
	sourceId: string;
	memo?: string | null;
	lines: Line[];
	reversesId?: string | null;
};

/** Writes one balanced journal into an open month. Zero lines are dropped. */
export async function postJournal(db: Db, actor: Actor, input: JournalInput) {
	const lines = input.lines
		.map((l) => ({ ...l, debit: l.debit ?? 0, credit: l.credit ?? 0 }))
		.filter((l) => l.debit !== 0 || l.credit !== 0);
	if (!isBalanced(lines)) throw new RuleError('unbalanced_journal');
	await assertOpen(db, input.date);
	const ids = await accountIdsFor(db, [...new Set(lines.map((l) => l.account))]);
	const [created] = await db
		.insert(journal)
		.values({
			postingDate: input.date,
			kind: input.kind,
			sourceType: input.sourceType,
			sourceId: input.sourceId,
			memo: input.memo ?? null,
			reversesId: input.reversesId ?? null,
			createdBy: actor.userId
		})
		.returning({ id: journal.id });
	await db.insert(journalLine).values(
		lines.map((l) => ({
			journalId: created.id,
			accountId: ids.get(l.account)!,
			party: l.party ?? null,
			debitPaise: l.debit,
			creditPaise: l.credit
		}))
	);
	return created.id;
}

/** Posts the mirror image of a journal on a date (normally today), linked to the original. */
export async function reverseJournal(
	db: Db,
	actor: Actor,
	journalId: string,
	date: StudioDate,
	memo: string | null
) {
	const [original] = await db.select().from(journal).where(eq(journal.id, journalId));
	if (!original) throw new RuleError('not_found');
	const lines = await db
		.select({
			code: ledgerAccount.code,
			party: journalLine.party,
			debit: journalLine.debitPaise,
			credit: journalLine.creditPaise
		})
		.from(journalLine)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
		.where(eq(journalLine.journalId, journalId));
	return postJournal(db, actor, {
		date,
		kind: 'reversal',
		sourceType: original.sourceType,
		sourceId: original.sourceId,
		memo,
		reversesId: journalId,
		lines: lines.map((l) => ({ account: l.code, party: l.party, debit: l.credit, credit: l.debit }))
	});
}

/** Debits minus credits on an account (optionally for one party, optionally up to a date). */
export async function balanceOf(
	db: Db,
	code: string,
	options: { party?: string; upTo?: StudioDate } = {}
) {
	const [row] = await db
		.select({
			total: sql<number>`coalesce(sum(${journalLine.debitPaise} - ${journalLine.creditPaise}), 0)::int`
		})
		.from(journalLine)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
		.innerJoin(journal, eq(journal.id, journalLine.journalId))
		.where(
			and(
				eq(ledgerAccount.code, code),
				options.party ? eq(journalLine.party, options.party) : undefined,
				options.upTo ? sql`${journal.postingDate} <= ${options.upTo}` : undefined
			)
		);
	return row.total;
}

/** Check day ends, so a reversal and its replacement on the same day count together. */
export async function assertCreditCovered(db: Db, party: Party, code = 'credit_already_used') {
	const daily = db
		.select({
			balance: sql`sum(sum(${journalLine.creditPaise} - ${journalLine.debitPaise}))
				over (order by ${journal.postingDate})`.as('balance')
		})
		.from(journalLine)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
		.innerJoin(journal, eq(journal.id, journalLine.journalId))
		.where(and(eq(ledgerAccount.code, 'customer_advances'), eq(journalLine.party, party)))
		.groupBy(journal.postingDate)
		.as('daily');
	const [short] = await db
		.select()
		.from(daily)
		.where(sql`${daily.balance} < 0`)
		.limit(1);
	if (short) throw new RuleError(code);
}

/** Read advances for all of a family's payers together, grouped by ledger party. */
export async function creditsOf(db: Db, parties: Party[]) {
	const rows = await db
		.select({
			party: journalLine.party,
			total: sql<number>`sum(${journalLine.creditPaise} - ${journalLine.debitPaise})::int`
		})
		.from(journalLine)
		.innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
		.where(and(eq(ledgerAccount.code, 'customer_advances'), inArray(journalLine.party, parties)))
		.groupBy(journalLine.party);
	return new Map(rows.map((row) => [row.party, row.total]));
}

/** A party's unused credit (advances not yet used), now or as it stood at the end of a day. */
export async function creditOf(db: Db, party: Party, upTo?: StudioDate) {
	return 0 - (await balanceOf(db, 'customer_advances', { party, upTo })) || 0;
}
