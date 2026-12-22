import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { charge } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { createMembership, endMembership, membershipsOf } from './memberships';
import { registerMember, type RegisterMemberInput } from './members';
import { seedPackages } from './packages';
import { createBatch } from './schedule';
import { ForbiddenError, RuleError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;
let parentId: string;
let childId: string;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
	await seedPackages(database.db, '2025-04-01');
	const batchId = (
		await createBatch(database, owner, {
			name: 'Evening',
			capacity: null,
			eligibility: 'all',
			activeFrom: '2026-04-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '17:00',
			endTime: '18:00',
			instructorUserId: null
		})
	).id;
	const base: RegisterMemberInput = {
		fullName: 'Meera Mehta',
		phone: '9111111111',
		joiningDate: '2026-04-01',
		category: 'senior',
		defaultBatchId: batchId,
		family: { kind: 'none' },
		guardians: []
	};
	parentId = (await registerMember(database, owner, base)).id;
	childId = (
		await registerMember(database, owner, {
			...base,
			fullName: 'Arjun Mehta',
			category: 'junior',
			phone: null,
			guardians: [{ guardianMemberId: parentId, relation: 'mother' }]
		})
	).id;
});

describe('memberships service', () => {
	it('gives one member a per-class membership and refuses a second at the same time', async () => {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-06-01'
		});
		await expect(
			createMembership(database, owner, {
				kind: 'monthly',
				packageId: 'senior',
				memberIds: [parentId],
				startDate: '2026-06-01'
			})
		).rejects.toEqual(new RuleError('already_has_membership', 'memberIds'));
	});

	it('pairs two members only on a pair package the owner chose', async () => {
		await expect(
			createMembership(database, owner, {
				kind: 'per_class',
				packageId: 'senior',
				memberIds: [parentId, childId],
				startDate: '2026-06-01'
			})
		).rejects.toEqual(new RuleError('package_needs_pair', 'packageId'));
		await expect(
			createMembership(database, owner, {
				kind: 'per_class',
				packageId: 'parent_child',
				memberIds: [parentId],
				startDate: '2026-06-01'
			})
		).rejects.toEqual(new RuleError('package_needs_pair', 'packageId'));

		const { id } = await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-06-01'
		});
		expect((await membershipsOf(database.db, childId)).map((m) => m.id)).toEqual([id]);
	});

	it('starts a monthly membership with its first month and the month’s charge', async () => {
		const { id } = await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-01-31'
		});
		const [found] = await membershipsOf(database.db, parentId);
		expect(found.periods).toEqual([
			expect.objectContaining({ from: '2026-01-31', to: '2026-02-28', amountPaise: 100000 })
		]);
		const charges = await database.db.select().from(charge).where(eq(charge.membershipId, id));
		expect(charges).toEqual([expect.objectContaining({ kind: 'month', amountPaise: 100000 })]);
	});

	it('uses a negotiated rate instead of the package price', async () => {
		const { id } = await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-06-01',
			customRatePaise: 90000
		});
		const charges = await database.db.select().from(charge).where(eq(charge.membershipId, id));
		expect(charges[0].amountPaise).toBe(90000);
	});

	it('frees a member once their membership has ended', async () => {
		const { id } = await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-06-01'
		});
		await endMembership(database, owner, id, '2026-07-01', 'Moving to monthly');
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-07-01'
		});
		expect(await membershipsOf(database.db, parentId)).toHaveLength(2);
	});

	it('leaves memberships to owners', async () => {
		await expect(
			createMembership(database, instructor, {
				kind: 'per_class',
				packageId: 'senior',
				memberIds: [parentId],
				startDate: '2026-06-01'
			})
		).rejects.toBeInstanceOf(ForbiddenError);
	});

	it('keeps a paid month running when a monthly plan is ended early', async () => {
		const { id } = await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-06-01'
		});
		await endMembership(database, owner, id, '2026-06-10');
		const [found] = await membershipsOf(database.db, parentId);
		expect(found.endedOn).toBe('2026-07-01');
		await expect(
			createMembership(database, owner, {
				kind: 'per_class',
				packageId: 'senior',
				memberIds: [parentId],
				startDate: '2026-06-10'
			})
		).rejects.toEqual(new RuleError('already_has_membership', 'memberIds'));
	});

	it('lets only one of two pairs made at the same moment share a member', async () => {
		const neighbour = await registerMember(database, owner, {
			fullName: 'Neighbour Nair',
			phone: '9222222222',
			joiningDate: '2026-04-01',
			category: 'senior',
			defaultBatchId: (await database.db.query.member.findFirst({
				where: (m, { eq }) => eq(m.id, parentId)
			}))!.defaultBatchId!,
			family: { kind: 'none' },
			guardians: []
		});
		const results = await Promise.allSettled([
			createMembership(database, owner, {
				kind: 'per_class',
				packageId: 'parent_child',
				memberIds: [parentId, childId],
				startDate: '2026-06-01'
			}),
			createMembership(database, owner, {
				kind: 'per_class',
				packageId: 'couple',
				memberIds: [neighbour.id, parentId],
				startDate: '2026-06-01'
			})
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
	});
});
