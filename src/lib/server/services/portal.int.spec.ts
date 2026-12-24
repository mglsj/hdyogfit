import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { grantMemberAccess } from './access';
import { addAnnouncement, removeAnnouncement } from './announcements';
import { applyMarks, openRoster } from './attendance';
import { billDocument, receiptDocument } from './documents';
import { ForbiddenError } from './errors';
import { createMembership, endMembership } from './memberships';
import { registerMember, type RegisterMemberInput } from './members';
import { seedPackages } from './packages';
import { payerSummary, recordPayment, refundCredit } from './payments';
import { attendanceMonth } from './attendance';
import { portalFees, portalHome, portalStatement } from './portal';
import { addCalendarException, createBatch } from './schedule';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let parent: Actor;
let morningId: string;
let eveningId: string;
let meeraId: string;
let arjunId: string;
let kiranId: string;
let mehta: string;
let rao: string;

const MONDAY = '2026-06-01';
const TODAY = '2026-06-03';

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

async function familyOf(memberId: string) {
	const row = await database.db.query.member.findFirst({
		where: (m, { eq }) => eq(m.id, memberId)
	});
	return `family:${row!.familyId}`;
}

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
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
	meeraId = (await registerMember(database, owner, base)).id;
	mehta = await familyOf(meeraId);
	arjunId = (
		await registerMember(database, owner, {
			...base,
			fullName: 'Arjun Mehta',
			category: 'junior',
			phone: null,
			defaultBatchId: eveningId,
			family: { kind: 'existing', familyId: mehta.slice(7) },
			guardians: [{ guardianMemberId: meeraId, relation: 'mother' }]
		})
	).id;
	kiranId = (
		await registerMember(database, owner, {
			...base,
			fullName: 'Kiran Rao',
			phone: '9333333333',
			family: { kind: 'new', name: 'Rao' }
		})
	).id;
	rao = await familyOf(kiranId);

	// The father signs in and was granted only his son.
	const client = await createUserWithRole(database, 'client', 'Father');
	await grantMemberAccess(database, owner, client.userId, arjunId);
	parent = { ...client, memberIds: [arjunId] };
});

async function bills() {
	// Arjun and Meera share a per-class plan; Meera also has her own monthly plan; Kiran too.
	await createMembership(database, owner, {
		kind: 'per_class',
		packageId: 'parent_child',
		memberIds: [meeraId, arjunId],
		startDate: '2026-01-01'
	});
	await createMembership(database, owner, {
		kind: 'monthly',
		packageId: 'senior',
		memberIds: [kiranId],
		startDate: '2026-06-01'
	});
	const morning = await openRoster(database, owner, morningId, MONDAY);
	const evening = await openRoster(database, owner, eveningId, MONDAY);
	const mark = (sessionId: string, memberId: string) => ({
		opId: crypto.randomUUID(),
		sessionId,
		memberId,
		intended: 'present' as const,
		baseVersion: 0
	});
	await applyMarks(database, owner, MONDAY, [
		mark(morning.session.id, meeraId),
		mark(evening.session.id, arjunId),
		mark(morning.session.id, kiranId)
	]);
}

const pay = (party: string, cash: number) =>
	recordPayment(database, owner, {
		opId: crypto.randomUUID(),
		party,
		receivedOn: MONDAY,
		cashPaise: cash,
		upiPaise: 0
	});

describe('family portal', () => {
	it('shows only this payer’s refunds to the family and the owner', async () => {
		for (const party of [mehta, rao]) {
			await pay(party, 150000);
			await refundCredit(database, owner, {
				opId: crypto.randomUUID(),
				party,
				date: TODAY,
				method: 'bank',
				amountPaise: 50000,
				reason: 'Private note'
			});
		}
		const statement = await portalStatement(database.db, parent, mehta);
		expect(statement.refunds).toEqual([{ movedOn: TODAY, amountPaise: 50000 }]);
		expect((await payerSummary(database.db, owner, mehta)).refunds).toEqual(statement.refunds);
		expect(statement.credit).toBe(100000);
	});

	it('keeps advances and receipts separate when a parent has two payers', async () => {
		const personal = `member:${arjunId}`;
		const first = await pay(personal, 1200);
		const second = await pay(mehta, 3400);
		const fees = await portalFees(database.db, parent);
		expect(fees.accounts).toMatchObject([
			{ party: personal, credit: 1200, due: 0 },
			{ party: mehta, credit: 3400, due: 0 }
		]);
		expect(fees.receipts.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());
	});

	it('shows only the granted child, with their plan', async () => {
		await bills();
		const home = await portalHome(database.db, parent, TODAY);
		expect(home.members.map((m) => m.fullName)).toEqual(['Arjun Mehta']);
		expect(home.members[0].plan).toMatchObject({ kind: 'per_class' });
	});

	it('shows the bills and receipts naming the child, and the family balance', async () => {
		await bills();
		const paid = await pay(mehta, 2000);
		const raoReceipt = await pay(rao, 1000);
		const fees = await portalFees(database.db, parent);
		expect(fees.accounts).toEqual([
			expect.objectContaining({ party: mehta, due: 7000 - 2000, credit: 0 })
		]);
		expect(fees.bills.map((b) => [[...b.members].sort(), b.total])).toEqual([
			[['Arjun Mehta', 'Meera Mehta'], 7000]
		]);
		expect(fees.receipts.map((r) => r.id)).toEqual([paid.id]);
		expect(fees.receipts.map((r) => r.id)).not.toContain(raoReceipt.id);
	});

	it('lets a client open their own documents but never another family’s', async () => {
		await bills();
		const fees = await portalFees(database.db, parent);
		await expect(billDocument(database.db, parent, fees.bills[0].id)).resolves.toBeTruthy();

		const raoBill = await database.db.query.bill.findFirst({
			where: (b, { eq }) => eq(b.party, rao)
		});
		await expect(billDocument(database.db, parent, raoBill!.id)).rejects.toBeInstanceOf(
			ForbiddenError
		);
		const raoReceipt = await pay(rao, 1000);
		await expect(receiptDocument(database.db, parent, raoReceipt.id)).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});

	it('shows attendance by month for the granted child only', async () => {
		await bills();
		const june = await attendanceMonth(database.db, parent, arjunId, '2026-06', MONDAY);
		expect(june.days.find((d) => d.date === MONDAY)).toEqual(
			expect.objectContaining({ status: 'present', batchName: 'Evening' })
		);
		expect(june.present).toBe(1);
		await expect(
			attendanceMonth(database.db, parent, meeraId, '2026-06', MONDAY)
		).rejects.toBeInstanceOf(ForbiddenError);
	});

	it('gives reminders for dues, closures for their batch and the studio’s notices', async () => {
		await bills();
		await addCalendarException(database, owner, {
			date: '2026-06-05',
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		await addCalendarException(database, owner, {
			date: '2026-06-06',
			batchId: morningId,
			kind: 'cancelled',
			reason: null
		});
		await addAnnouncement(database, owner, {
			title: 'Yoga day on 21 June',
			body: 'Come in white.',
			startsOn: '2026-06-01',
			endsOn: '2026-06-21'
		});
		const old = await addAnnouncement(database, owner, {
			title: 'Old news',
			body: null,
			startsOn: '2026-05-01',
			endsOn: '2026-05-31'
		});
		const home = await portalHome(database.db, parent, TODAY);
		expect(home.notices.map((n) => n.kind)).toEqual(['announcement', 'dues', 'closure']);
		expect(home.notices[0]).toMatchObject({ title: 'Yoga day on 21 June' });
		expect(home.notices[1]).toMatchObject({ amount: 7000 });
		// The morning batch's cancellation is not Arjun's class.
		expect(home.notices[2]).toMatchObject({ date: '2026-06-05', kind: 'closure' });

		await removeAnnouncement(database, owner, old.id);
	});

	it('is for clients only, and only owners post notices', async () => {
		const instructor = await createUserWithRole(database, 'instructor');
		await expect(portalHome(database.db, instructor, TODAY)).rejects.toBeInstanceOf(ForbiddenError);
		await expect(
			addAnnouncement(database, parent, { title: 'x', body: null, startsOn: TODAY, endsOn: null })
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('family portal review fixes', () => {
	const mark = async (batchId: string, memberId: string, date = MONDAY) => {
		const roster = await openRoster(database, owner, batchId, date);
		await applyMarks(database, owner, date, [
			{
				opId: crypto.randomUUID(),
				sessionId: roster.session.id,
				memberId,
				intended: 'present',
				baseVersion: 0
			}
		]);
	};

	it('shows a bill shared with another family, but not that family’s balance or receipts', async () => {
		// Kiran's family pays for a pair plan with Arjun.
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [kiranId, arjunId],
			startDate: '2026-01-01'
		});
		await mark(eveningId, arjunId);
		const raoReceipt = await pay(rao, 1000);

		const fees = await portalFees(database.db, parent);
		expect(fees.bills).toHaveLength(1);
		expect(fees.bills[0].members).toContain('Arjun Mehta');
		expect(fees.accounts.map((a) => a.party)).not.toContain(rao);
		expect(fees.receipts.map((r) => r.id)).not.toContain(raoReceipt.id);
		// The bill itself, without who else is in the paying family or how they paid.
		const seen = await billDocument(database.db, parent, fees.bills[0].id);
		expect(seen).toMatchObject({
			total: fees.bills[0].total,
			paid: fees.bills[0].paid,
			payer: { name: 'Arjun Mehta', members: [] },
			party: '',
			settlements: []
		});
		expect(seen.snapshot).not.toHaveProperty('payer');
		expect(JSON.stringify(seen)).not.toContain(raoReceipt.receiptNumber);
		const whole = await billDocument(database.db, owner, fees.bills[0].id);
		expect(whole.party).toBe(rao);
		expect(whole.settlements.length).toBeGreaterThan(0);
		await expect(receiptDocument(database.db, parent, raoReceipt.id)).rejects.toBeInstanceOf(
			ForbiddenError
		);
		await expect(portalStatement(database.db, parent, rao)).rejects.toBeInstanceOf(ForbiddenError);
		const home = await portalHome(database.db, parent, TODAY);
		expect(home.notices.filter((n) => n.kind === 'dues')).toEqual([]);
	});

	it('shows the new plan, not the one that ends today', async () => {
		const old = await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'junior',
			memberIds: [arjunId],
			startDate: '2026-01-01'
		});
		await endMembership(database, owner, old.id, TODAY);
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'junior',
			memberIds: [arjunId],
			startDate: TODAY
		});
		const home = await portalHome(database.db, parent, TODAY);
		expect(home.members[0].plan).toMatchObject({ kind: 'monthly', validUntil: '2026-07-02' });
	});

	it('names the last covered day in the renewal reminder', async () => {
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'junior',
			memberIds: [arjunId],
			startDate: '2026-05-08'
		});
		const home = await portalHome(database.db, parent, TODAY);
		const renewal = home.notices.find((n) => n.kind === 'renewal');
		expect(renewal).toMatchObject({ date: home.members[0].plan!.validUntil });
		expect(renewal).toMatchObject({ date: '2026-06-07' });
	});

	it('gives a statement of a payer’s bills and payments', async () => {
		await bills();
		const paid = await pay(mehta, 2000);
		const statement = await portalStatement(database.db, parent, mehta);
		expect(statement).toMatchObject({ party: mehta, name: 'Mehta family', due: 5000, credit: 0 });
		expect(statement.bills.map((b) => b.total)).toEqual([7000]);
		expect(statement.payments.map((p) => p.id)).toEqual([paid.id]);
	});
});
