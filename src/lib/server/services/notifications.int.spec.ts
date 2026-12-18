import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { addPeriod, createMembership } from './memberships';
import { registerMember, type RegisterMemberInput } from './members';
import { listNotifications, markNotificationsSeen } from './notifications';
import { seedPackages } from './packages';
import { recordPayment } from './payments';
import { createBatch } from './schedule';
import { ForbiddenError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let otherOwner: Actor;
let base: RegisterMemberInput;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	otherOwner = await createUserWithRole(database, 'owner');
	await seedPackages(database.db, '2026-01-01');
	const batchId = (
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
	base = {
		fullName: 'Meera Mehta',
		phone: '9111111111',
		joiningDate: '2026-01-01',
		category: 'senior',
		defaultBatchId: batchId,
		family: { kind: 'none' },
		guardians: []
	};
});

async function monthlyFrom(startDate: string, fullName = 'Meera Mehta') {
	const { id: memberId } = await registerMember(database, owner, { ...base, fullName });
	await createMembership(database, owner, {
		kind: 'monthly',
		packageId: 'senior',
		memberIds: [memberId],
		startDate
	});
	return memberId;
}

describe('notifications', () => {
	it('tells owners who owes fees for months that have started', async () => {
		const memberId = await monthlyFrom('2026-05-05');
		const { items, unread } = await listNotifications(database.db, owner, '2026-05-10');
		expect(items).toContainEqual(
			expect.objectContaining({
				kind: 'due',
				name: 'Meera Mehta',
				duePaise: 100000,
				since: '2026-05-05',
				href: `/finance/payer/${encodeURIComponent(`member:${memberId}`)}`,
				seen: false
			})
		);
		expect(unread).toBe(items.length);
	});

	it('leaves out bills for months that have not started yet', async () => {
		await monthlyFrom('2026-06-05');
		const { items } = await listNotifications(database.db, owner, '2026-05-10');
		expect(items.filter((n) => n.kind === 'due')).toEqual([]);
	});

	it('drops a payer once they have paid', async () => {
		const memberId = await monthlyFrom('2026-05-05');
		await recordPayment(database, owner, {
			party: `member:${memberId}`,
			opId: crypto.randomUUID(),
			receivedOn: '2026-05-06',
			cashPaise: 100000,
			upiPaise: 0
		});
		const { items } = await listNotifications(database.db, owner, '2026-05-10');
		expect(items.filter((n) => n.kind === 'due')).toEqual([]);
	});

	it('warns about monthly plans running out within five days', async () => {
		await monthlyFrom('2026-05-05');
		const early = await listNotifications(database.db, owner, '2026-05-30');
		expect(early.items.filter((n) => n.kind === 'renewal')).toEqual([]);
		const { items } = await listNotifications(database.db, owner, '2026-05-31');
		expect(items).toContainEqual(
			expect.objectContaining({ kind: 'renewal', name: 'Meera Mehta', renewsOn: '2026-06-05' })
		);
	});

	it('remembers what each owner has seen, and shows it again when it changes', async () => {
		const memberId = await monthlyFrom('2026-05-05');
		const first = await listNotifications(database.db, owner, '2026-05-10');
		await markNotificationsSeen(
			database.db,
			owner,
			first.items.map((n) => n.key)
		);

		const again = await listNotifications(database.db, owner, '2026-05-10');
		expect(again.unread).toBe(0);
		expect(again.items.every((n) => n.seen)).toBe(true);
		// Another owner hasn't seen them.
		expect((await listNotifications(database.db, otherOwner, '2026-05-10')).unread).toBe(
			first.items.length
		);

		// Part payment: the amount due changes, so it is news again.
		await recordPayment(database, owner, {
			party: `member:${memberId}`,
			opId: crypto.randomUUID(),
			receivedOn: '2026-05-11',
			cashPaise: 80000,
			upiPaise: 0
		});
		const later = await listNotifications(database.db, owner, '2026-05-12');
		expect(later.items).toContainEqual(
			expect.objectContaining({ kind: 'due', duePaise: 20000, seen: false })
		);
	});

	it("treats next month's fee as new even when it is the same amount", async () => {
		const { id: memberId } = await registerMember(database, owner, base);
		const plan = await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [memberId],
			startDate: '2026-05-05'
		});
		const may = await listNotifications(database.db, owner, '2026-05-10');
		await markNotificationsSeen(
			database.db,
			owner,
			may.items.map((n) => n.key)
		);
		await recordPayment(database, owner, {
			party: `member:${memberId}`,
			opId: crypto.randomUUID(),
			receivedOn: '2026-05-10',
			cashPaise: 100000,
			upiPaise: 0
		});
		await database.transaction((tx) =>
			addPeriod(tx, owner, {
				membershipId: plan.id,
				packageId: 'senior',
				customRatePaise: null,
				anchor: '2026-05-05',
				from: '2026-06-05'
			})
		);
		const june = await listNotifications(database.db, owner, '2026-06-10');
		expect(june.items).toContainEqual(
			expect.objectContaining({ kind: 'due', duePaise: 100000, since: '2026-06-05', seen: false })
		);
	});

	it('gives each partner on a shared monthly plan their own renewal notice', async () => {
		const { id: a } = await registerMember(database, owner, base);
		const { id: b } = await registerMember(database, owner, { ...base, fullName: 'Mohan Mehta' });
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'couple',
			memberIds: [a, b],
			startDate: '2026-05-05'
		});
		const { items } = await listNotifications(database.db, owner, '2026-05-31');
		const renewals = items.filter((n) => n.kind === 'renewal');
		expect(renewals).toHaveLength(2);
		expect(new Set(items.map((n) => n.key)).size).toBe(items.length);
	});

	it('is for owners only', async () => {
		const instructor = await createUserWithRole(database, 'instructor');
		await expect(listNotifications(database.db, instructor, '2026-05-10')).rejects.toThrow(
			ForbiddenError
		);
		await expect(markNotificationsSeen(database.db, instructor, ['x'])).rejects.toThrow(
			ForbiddenError
		);
	});
});
