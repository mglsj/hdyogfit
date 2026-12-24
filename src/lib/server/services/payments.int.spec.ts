import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { allocation, journal, journalLine, payment } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { applyMarks, openRoster } from './attendance';
import { createMembership } from './memberships';
import { registerMember, type RegisterMemberInput } from './members';
import { seedPackages } from './packages';
import { createBatch } from './schedule';
import { ForbiddenError, RuleError } from './errors';
import { balanceOf, creditOf } from './ledger';
import { correctPayment, payerSummary, recordPayment, refundCredit, voidPayment } from './payments';
import { lockMonth, reopenMonth } from './finance';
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

async function ledgerBalances() {
	const [row] = await database.db
		.select({
			debit: sql<number>`coalesce(sum(${journalLine.debitPaise}),0)::int`,
			credit: sql<number>`coalesce(sum(${journalLine.creditPaise}),0)::int`
		})
		.from(journalLine);
	return row;
}

async function monthlyBills() {
	// Two monthly bills for the family: ₹500 (a negotiated junior rate) and ₹1,000.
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

describe('recording payments', () => {
	it('replays the original selection even after the chosen bill is paid', async () => {
		await monthlyBills();
		const { bills } = await payerSummary(database.db, owner, family);
		const input = { opId: crypto.randomUUID(), billIds: [bills[1].id] };
		const [first, again] = await Promise.all([pay(100000, 0, input), pay(100000, 0, input)]);
		expect(again.id).toBe(first.id);
		expect(first.snapshot).toMatchObject({ bills: [{ number: bills[1].number }] });
		for (const change of [
			{ billIds: undefined },
			{ billIds: bills.map((b) => b.id) },
			{ note: 'Changed' },
			{ party: `member:${parentId}` },
			{ receivedOn: '2026-06-02' },
			{ cashPaise: 90000 }
		]) {
			await expect(pay(100000, 0, { ...input, ...change })).rejects.toEqual(
				new RuleError('request_used')
			);
		}
		await expect(pay(100000, 0, { billIds: input.billIds })).rejects.toEqual(
			new RuleError('bills_already_paid')
		);
		expect((await payerSummary(database.db, owner, family)).payments).toHaveLength(1);
	});

	it('settles the oldest bills first: ₹1,200 against ₹500 and ₹1,000 leaves ₹300 due', async () => {
		await monthlyBills();
		const receipt = await pay(70000, 50000);
		expect(receipt.receiptNumber).toBe('HYF/2026-27/0001');
		const summary = await payerSummary(database.db, owner, family);
		expect(summary.due).toBe(30000);
		expect(summary.bills.map((b) => [b.total, b.paid])).toEqual([
			[50000, 50000],
			[100000, 70000]
		]);
		expect(await balanceOf(database.db, 'cash')).toBe(70000);
		expect(await balanceOf(database.db, 'bank')).toBe(50000);
		const totals = await ledgerBalances();
		expect(totals.debit).toBe(totals.credit);
	});

	it('keeps what is paid beyond the dues as credit, used by the next bill', async () => {
		await pay(150000);
		expect(await creditOf(database.db, family)).toBe(150000);
		await monthlyBills();
		expect(await creditOf(database.db, family)).toBe(0);
		expect((await payerSummary(database.db, owner, family)).due).toBe(0);
	});

	it('lets the owner choose which bill a payment settles, refusing too much', async () => {
		await monthlyBills();
		const { bills } = await payerSummary(database.db, owner, family);
		const newer = bills[1];
		await pay(100000, 0, { allocations: [{ billId: newer.id, amount: 100000 }] });
		const after = await payerSummary(database.db, owner, family);
		expect(after.bills.map((b) => b.paid)).toEqual([0, 100000]);

		await expect(
			pay(10000, 0, { allocations: [{ billId: bills[0].id, amount: 60000 }] })
		).rejects.toEqual(new RuleError('over_allocation'));
	});

	it('leaves nothing behind when saving fails part-way', async () => {
		await monthlyBills();
		const { bills } = await payerSummary(database.db, owner, family);
		// Over-allocating a bill fails after the receipt number and payment were written.
		await expect(
			pay(200000, 0, { allocations: [{ billId: bills[0].id, amount: 200000 }] })
		).rejects.toEqual(new RuleError('over_allocation'));
		expect(await database.db.select().from(payment)).toEqual([]);
		expect(await database.db.select().from(allocation)).toEqual(
			expect.not.arrayContaining([expect.objectContaining({ source: 'payment' })])
		);
		const payments = await database.db
			.select()
			.from(journal)
			.where(sql`${journal.kind} = 'payment'`);
		expect(payments).toEqual([]);
		expect((await pay(1000)).receiptNumber).toBe('HYF/2026-27/0001');
	});

	it('returns the same receipt when the same save is retried', async () => {
		const opId = crypto.randomUUID();
		const first = await pay(5000, 0, { opId });
		const again = await pay(5000, 0, { opId });
		expect(again.id).toBe(first.id);
		expect(await database.db.select().from(payment)).toHaveLength(1);
	});

	it('numbers receipts per financial year, unique even when saved at once', async () => {
		const many = await Promise.all([1, 2, 3, 4].map(() => pay(1000)));
		expect(new Set(many.map((r) => r.receiptNumber)).size).toBe(4);
		const march = await pay(1000, 0, { receivedOn: '2027-03-31' });
		const april = await pay(1000, 0, { receivedOn: '2027-04-01' });
		expect(march.receiptNumber).toBe('HYF/2026-27/0005');
		expect(april.receiptNumber).toBe('HYF/2027-28/0001');
	});

	it('is for owners only, even when a teacher’s phone retries', async () => {
		await expect(
			recordPayment(database, instructor, {
				opId: crypto.randomUUID(),
				party: family,
				receivedOn: MONDAY,
				cashPaise: 5000,
				upiPaise: 0
			})
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('day rates and payments', () => {
	beforeEach(async () => {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-01-01'
		});
	});

	const mark = (sessionId: string, memberId: string, intended: 'present' | 'absent', base = 0) => ({
		opId: crypto.randomUUID(),
		sessionId,
		memberId,
		intended,
		baseVersion: base
	});

	it('parent pays ₹50, the child comes later, ₹20 remains; undoing after full payment leaves ₹20 credit', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(morning.session.id, parentId, 'present')]);
		await pay(5000);
		expect((await payerSummary(database.db, owner, family)).due).toBe(0);

		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId, 'present')]);
		expect((await payerSummary(database.db, owner, family)).due).toBe(2000);

		await pay(2000);
		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId, 'absent', 1)]);
		const summary = await payerSummary(database.db, owner, family);
		expect(summary.due).toBe(0);
		expect(summary.credit).toBe(2000);
	});

	it('shows a shared bill against both members but counts it once', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [
			mark(morning.session.id, parentId, 'present'),
			mark(evening.session.id, childId, 'present')
		]);
		const summary = await payerSummary(database.db, owner, family);
		expect(summary.bills).toHaveLength(1);
		expect(summary.bills[0].members.map((m) => m.fullName).sort()).toEqual([
			'Arjun Mehta',
			'Meera Mehta'
		]);
		expect(summary.due).toBe(7000);
	});
});

describe('corrections', () => {
	it('checks the original receipt and refund details on retries', async () => {
		const first = await pay(10000);
		const input = { opId: crypto.randomUUID(), receivedOn: MONDAY, cashPaise: 9000, upiPaise: 0 };
		const correct = () => correctPayment(database, owner, first.id, input);
		const [saved, replay] = await Promise.all([correct(), correct()]);
		expect(replay.id).toBe(saved.id);
		await expect(correctPayment(database, owner, crypto.randomUUID(), input)).rejects.toEqual(
			new RuleError('request_used')
		);
		await expect(correctPayment(database, owner, saved.id, input)).rejects.toEqual(
			new RuleError('request_used')
		);
		await expect(
			correctPayment(database, owner, first.id, { ...input, note: 'New' })
		).rejects.toEqual(new RuleError('request_used'));
		await expect(pay(9000, 0, input)).rejects.toEqual(new RuleError('request_used'));
		const refund = {
			opId: crypto.randomUUID(),
			party: family,
			date: MONDAY,
			amountPaise: 5000,
			method: 'cash' as const,
			reason: 'Leaving'
		};
		await Promise.all([
			refundCredit(database, owner, refund),
			refundCredit(database, owner, refund)
		]);
		// A retry that arrives after midnight is dated the next day, and is still the same refund.
		await refundCredit(database, owner, { ...refund, date: '2026-12-31' });
		await expect(refundCredit(database, owner, { ...refund, amountPaise: 8000 })).rejects.toEqual(
			new RuleError('request_used')
		);
		expect(await creditOf(database.db, family)).toBe(4000);
	});

	it('voids a payment by reversing it, never reusing its receipt number', async () => {
		await monthlyBills();
		const first = await pay(150000);
		await voidPayment(database, owner, first.id, 'Counted twice', MONDAY);
		expect((await payerSummary(database.db, owner, family)).due).toBe(150000);
		expect(await balanceOf(database.db, 'cash')).toBe(0);
		await expect(voidPayment(database, owner, first.id, 'again', MONDAY)).rejects.toEqual(
			new RuleError('already_voided')
		);
		expect((await pay(1000)).receiptNumber).toBe('HYF/2026-27/0002');
		await expect(voidPayment(database, owner, first.id, '', MONDAY)).rejects.toEqual(
			new RuleError('reason_required', 'reason')
		);
	});

	it('refunds unused credit, never more than there is', async () => {
		await pay(10000);
		await expect(
			refundCredit(database, owner, {
				opId: crypto.randomUUID(),
				party: family,
				amountPaise: 20000,
				method: 'cash',
				date: MONDAY,
				reason: 'Leaving'
			})
		).rejects.toEqual(new RuleError('not_enough_credit'));
		await refundCredit(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			amountPaise: 10000,
			method: 'cash',
			date: MONDAY,
			reason: 'Leaving'
		});
		expect(await creditOf(database.db, family)).toBe(0);
		expect(await balanceOf(database.db, 'cash')).toBe(0);
	});

	it('refuses payments dated in a locked month until an owner reopens it with a reason', async () => {
		await lockMonth(database, owner, '2026-06');
		await expect(pay(1000)).rejects.toEqual(new RuleError('month_locked'));
		await expect(reopenMonth(database, owner, '2026-06', ' ')).rejects.toEqual(
			new RuleError('reason_required', 'reason')
		);
		await reopenMonth(database, owner, '2026-06', 'Missed a cash payment');
		expect((await pay(1000)).receiptNumber).toBe('HYF/2026-27/0001');
	});
});

describe('payments before service', () => {
	it('moves only the scheduled part out of advance on each bill date and undoes both', async () => {
		await monthlyBills();
		const paid = await pay(120000, 40000, { receivedOn: '2026-04-30' });
		const credit = (date: string) => creditOf(database.db, family, date);
		expect(await credit('2026-04-30')).toBe(160000);
		expect(await balanceOf(database.db, 'receivables', { upTo: '2026-04-30' })).toBe(0);
		expect(await credit('2026-05-01')).toBe(110000);
		expect(await credit('2026-05-10')).toBe(10000);
		expect(paid.snapshot).toMatchObject({ credit: 10000 });
		expect((await payerSummary(database.db, owner, family)).due).toBe(0);

		const replacement = await correctPayment(database, owner, paid.id, {
			opId: crypto.randomUUID(),
			receivedOn: '2026-05-05',
			cashPaise: 120000,
			upiPaise: 0
		});
		expect(await credit('2026-04-30')).toBe(0);
		expect(await credit('2026-05-05')).toBe(70000);
		expect(await credit('2026-05-10')).toBe(0);
		await voidPayment(database, owner, replacement.id, 'Duplicate', '2026-05-06');
		expect(await credit('2026-05-06')).toBe(0);
		expect(await credit('2026-05-10')).toBe(0);
		expect((await payerSummary(database.db, owner, family)).due).toBe(150000);
	});

	it('reserves a future payment and only refunds the unclaimed part', async () => {
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2030-06-01'
		});
		const [bill] = (await payerSummary(database.db, owner, family)).bills;
		await pay(105000, 0, { billIds: [bill.id] });
		expect(await creditOf(database.db, family, MONDAY)).toBe(105000);
		expect(await creditOf(database.db, family)).toBe(5000);
		await expect(
			refundCredit(database, owner, {
				opId: crypto.randomUUID(),
				party: family,
				amountPaise: 6000,
				method: 'cash',
				date: MONDAY,
				reason: 'Leaving'
			})
		).rejects.toEqual(new RuleError('not_enough_credit'));
	});

	it('applies a chosen bill in the first open month after its locked date', async () => {
		await monthlyBills();
		const [bill] = (await payerSummary(database.db, owner, family)).bills;
		await lockMonth(database, owner, '2026-05');
		await pay(50000, 0, { receivedOn: '2026-04-30', billIds: [bill.id] });
		expect(await creditOf(database.db, family, '2026-05-31')).toBe(50000);
		expect(await creditOf(database.db, family, MONDAY)).toBe(0);
	});
});

describe('money report', () => {
	it('counts fees earned and money collected separately, and voids take collections back', async () => {
		const { moneySummary } = await import('./finance');
		await monthlyBills();
		const paid = await pay(100000, 20000);
		const may = await moneySummary(database.db, owner, '2026-05-01', '2026-06-01');
		expect(may.revenue).toBe(150000);
		expect(may.collected).toBe(0);
		let june = await moneySummary(database.db, owner, '2026-06-01', '2026-07-01');
		expect(june.collected).toBe(120000);
		expect(june.dues).toBe(30000);
		await voidPayment(database, owner, paid.id, 'Wrong family', '2026-06-02');
		june = await moneySummary(database.db, owner, '2026-06-01', '2026-07-01');
		expect(june.collected).toBe(0);
		expect(june.dues).toBe(150000);
	});
});

describe('review fixes', () => {
	const mark = (sessionId: string, memberId: string, intended: 'present' | 'absent', base = 0) => ({
		opId: crypto.randomUUID(),
		sessionId,
		memberId,
		intended,
		baseVersion: base
	});

	async function pairPlan() {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-01-01'
		});
	}

	it('voiding a payment after its bill went down takes the released credit back too', async () => {
		await pairPlan();
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [
			mark(morning.session.id, parentId, 'present'),
			mark(evening.session.id, childId, 'present')
		]);
		const paid = await pay(7000);
		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId, 'absent', 1)]);
		expect((await payerSummary(database.db, owner, family)).credit).toBe(2000);

		await voidPayment(database, owner, paid.id, 'Wrong family', MONDAY);
		const after = await payerSummary(database.db, owner, family);
		expect(after.credit).toBe(0);
		expect(after.due).toBe(5000);
		expect(after.bills[0]).toMatchObject({ total: 5000, paid: 0, due: 5000 });
		expect(await balanceOf(database.db, 'cash')).toBe(0);
	});

	it('refuses to void when the credit it left was already used', async () => {
		const advance = await pay(150000);
		await monthlyBills();
		await expect(voidPayment(database, owner, advance.id, 'Oops', MONDAY)).rejects.toEqual(
			new RuleError('credit_already_used')
		);
	});

	it('a backdated charge uses a later advance only from today, leaving past months as they were', async () => {
		await pairPlan();
		await pay(5000, 0, { receivedOn: '2026-06-10' });
		const may = await openRoster(database, owner, morningId, '2026-05-04');
		await applyMarks(
			database,
			owner,
			'2026-05-04',
			[mark(may.session.id, parentId, 'present')],
			'2026-06-15'
		);
		const summary = await payerSummary(database.db, owner, family);
		expect(summary.due).toBe(0);
		expect(await creditOf(database.db, family, '2026-06-10')).toBe(5000);
		expect(await creditOf(database.db, family)).toBe(0);
		const { moneySummary } = await import('./finance');
		const mayEnd = await moneySummary(database.db, owner, '2026-05-01', '2026-06-01');
		expect(mayEnd.credit).toBe(0);
		expect(mayEnd.dues).toBe(5000);
	});

	it('bills a pair from two families to the family of the person the plan is for', async () => {
		const other = await registerMember(database, owner, {
			fullName: 'Kiran Rao',
			phone: null,
			joiningDate: '2026-01-01',
			category: 'junior',
			defaultBatchId: eveningId,
			family: { kind: 'new', name: 'Rao' },
			guardians: [{ guardianMemberId: parentId, relation: 'mother' }]
		});
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'parent_child',
			memberIds: [other.id, parentId],
			startDate: '2026-06-01'
		});
		const { partyOfMember } = await import('./ledger');
		const rao = await partyOfMember(database.db, other.id);
		expect((await payerSummary(database.db, owner, rao)).bills).toHaveLength(1);
		expect((await payerSummary(database.db, owner, family)).bills).toHaveLength(0);
	});

	it('keeps a payment as credit when the owner chose no bills, and refuses a repeated refund', async () => {
		await monthlyBills();
		await pay(10000, 0, { allocations: [] });
		const summary = await payerSummary(database.db, owner, family);
		expect(summary.credit).toBe(10000);
		expect(summary.due).toBe(150000);

		const credit = await creditOf(database.db, family);
		const opId = crypto.randomUUID();
		const refund = () =>
			refundCredit(database, owner, {
				opId,
				party: family,
				amountPaise: 1000,
				method: 'cash',
				date: MONDAY,
				reason: 'Leaving'
			});
		await refund();
		await refund();
		expect(await creditOf(database.db, family)).toBe(credit - 1000);
	});

	it('prints bills with the names and studio details they were issued with', async () => {
		await monthlyBills();
		const { billDocument } = await import('./documents');
		const { saveStudioDetails } = await import('./studio');
		const { bills } = await payerSummary(database.db, owner, family);
		await database.db.execute(sql`update family set name = 'Renamed'`);
		await saveStudioDetails(database, owner, { name: 'New Name Studio' });
		const doc = await billDocument(database.db, owner, bills[0].id);
		expect(doc.payer.name).toBe('Mehta family');
		expect(doc.studio.name).toBe('Heeradhan YogFit');
	});

	it('lists who owes, largest first, with a count', async () => {
		await monthlyBills();
		const { payersWithDues } = await import('./payments');
		const owing = await payersWithDues(database.db, owner, 5);
		expect(owing).toEqual({
			count: 1,
			payers: [{ party: family, due: 150000, name: 'Mehta family' }]
		});
	});
});

describe('correcting a payment', () => {
	it('keeps the advance funded on the refund date even when the final balance is zero', async () => {
		const advance = await pay(100000, 0, { receivedOn: '2026-05-01' });
		await refundCredit(database, owner, {
			opId: crypto.randomUUID(),
			party: family,
			amountPaise: 100000,
			method: 'cash',
			date: '2026-05-10',
			reason: 'Leaving'
		});
		await expect(correct(advance.id, 100000)).rejects.toEqual(new RuleError('credit_already_used'));
		expect(await creditOf(database.db, family, '2026-05-01')).toBe(100000);
		expect((await payerSummary(database.db, owner, family)).payments).toHaveLength(1);
		await pay(20000);
		await expect(correct(advance.id, 80000, 0, '2026-05-01')).rejects.toEqual(
			new RuleError('credit_already_used')
		);
	});

	const correct = (id: string, cash: number, upi = 0, receivedOn = MONDAY) =>
		correctPayment(
			database,
			owner,
			id,
			{ opId: crypto.randomUUID(), receivedOn, cashPaise: cash, upiPaise: upi, note: null },
			'2026-06-20'
		);

	it('replaces the receipt and settles the same bills with the right amount', async () => {
		await monthlyBills();
		const wrong = await pay(50000);
		const right = await correct(wrong.id, 0, 120000, '2026-06-02');
		const after = await payerSummary(database.db, owner, family);
		expect(after.due).toBe(30000);
		expect(right.receiptNumber).not.toBe(wrong.receiptNumber);
		const old = after.payments.find((p) => p.id === wrong.id)!;
		expect(old.voidedAt).not.toBeNull();
		expect(old.replacedById).toBe(right.id);
		// The wrong cash is gone from its own day, not from the day it was noticed.
		expect(await balanceOf(database.db, 'cash', { upTo: MONDAY })).toBe(0);
		expect(await balanceOf(database.db, 'bank')).toBe(120000);
		const totals = await ledgerBalances();
		expect(totals.debit).toBe(totals.credit);
	});

	it('keeps paying the bill the owner had chosen, not the oldest', async () => {
		await monthlyBills();
		const [, second] = (await payerSummary(database.db, owner, family)).bills;
		const chosen = await pay(100000, 0, { allocations: [{ billId: second.id, amount: 100000 }] });
		await correct(chosen.id, 0, 100000);
		const { bills } = await payerSummary(database.db, owner, family);
		expect(bills.map((b) => b.paid)).toEqual([0, 100000]);
	});

	it('keeps how the owner had split it between bills', async () => {
		await monthlyBills();
		const { bills } = await payerSummary(database.db, owner, family);
		const split = await pay(10000, 0, {
			allocations: bills.map((b) => ({ billId: b.id, amount: 5000 }))
		});
		const paid = async () =>
			(await payerSummary(database.db, owner, family)).bills.map((b) => b.paid);
		const upi = await correct(split.id, 0, 10000);
		expect(await paid()).toEqual([5000, 5000]);
		// More money tops up the same bills, oldest first; less comes off the newest.
		const more = await correct(upi.id, 12000);
		expect(await paid()).toEqual([7000, 5000]);
		await correct(more.id, 8000);
		expect(await paid()).toEqual([7000, 1000]);
	});

	it('keeps what the owner had left as advance', async () => {
		await monthlyBills();
		const [first] = (await payerSummary(database.db, owner, family)).bills;
		const part = await pay(10000, 0, { allocations: [{ billId: first.id, amount: 4000 }] });
		await correct(part.id, 0, 10000);
		const after = await payerSummary(database.db, owner, family);
		expect([after.bills.map((b) => b.paid), after.credit]).toEqual([[4000, 0], 6000]);
	});

	it('works when its advance already paid a later bill, as long as the money still covers it', async () => {
		const advance = await pay(150000);
		await monthlyBills();
		await expect(voidPayment(database, owner, advance.id, 'Wrong')).rejects.toEqual(
			new RuleError('credit_already_used')
		);
		await expect(correct(advance.id, 100000)).rejects.toEqual(new RuleError('credit_already_used'));
		await correct(advance.id, 160000);
		const after = await payerSummary(database.db, owner, family);
		expect([after.due, after.credit]).toEqual([0, 10000]);
	});

	it('returns the same receipt when the save is retried, and refuses a cancelled one', async () => {
		const wrong = await pay(50000);
		const input = {
			opId: crypto.randomUUID(),
			receivedOn: MONDAY,
			cashPaise: 60000,
			upiPaise: 0,
			note: null
		};
		const first = await correctPayment(database, owner, wrong.id, input);
		const again = await correctPayment(database, owner, wrong.id, input);
		expect(again.id).toBe(first.id);
		await expect(correct(wrong.id, 70000)).rejects.toEqual(new RuleError('already_voided'));
		await expect(
			correctPayment(database, instructor, first.id, { ...input, opId: crypto.randomUUID() })
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});
