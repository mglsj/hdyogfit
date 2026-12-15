import { beforeEach, describe, expect, it } from 'vitest';
import { user } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import {
	checkLogin,
	claimInvitation,
	grantMemberAccess,
	inviteUser,
	listAccess,
	loadActor,
	loadOrClaimActor,
	revokeInvitation,
	revokeMemberAccess,
	setUserActive
} from './access';
import { getMember, registerMember } from './members';
import { createBatch } from './schedule';
import { ForbiddenError, RuleError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let batchId: string;
let parentId: string;
let childId: string;

/** What Better Auth does on a first sign-in: create the user row. */
async function signUp(email: string) {
	const [created] = await database.db
		.insert(user)
		.values({ name: email, email, emailVerified: true })
		.returning({ id: user.id });
	return created.id;
}

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	batchId = (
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
	parentId = (
		await registerMember(database, owner, {
			fullName: 'Asha Verma',
			phone: '9876543210',
			joiningDate: '2026-04-01',
			category: 'senior',
			defaultBatchId: batchId,
			family: { kind: 'new', name: 'Verma' },
			guardians: []
		})
	).id;
	childId = (
		await registerMember(database, owner, {
			fullName: 'Kabir Verma',
			phone: '9876543210',
			joiningDate: '2026-04-01',
			category: 'junior',
			defaultBatchId: batchId,
			family: { kind: 'none' },
			guardians: [{ guardianMemberId: parentId, relation: 'mother' }]
		})
	).id;
});

async function inviteAndSignIn(email: string, memberIds: string[]) {
	await inviteUser(database, owner, { email, displayName: 'Guardian', role: 'client', memberIds });
	expect(await checkLogin(database.db, { email, emailVerified: true })).toEqual({ ok: true });
	const userId = await signUp(email);
	await claimInvitation(database, { userId, email });
	return (await loadActor(database.db, userId))!;
}

describe('access service', () => {
	it('lets an invited guardian sign in and see only the granted child', async () => {
		const guardian = await inviteAndSignIn('Father@Example.com', [childId]);
		expect(guardian).toMatchObject({ role: 'client', memberIds: [childId] });
		expect(await getMember(database.db, guardian, childId)).not.toBeNull();
		// Same family, but the adult never granted access
		expect(await getMember(database.db, guardian, parentId)).toBeNull();
	});

	it('supports a second guardian with independent access', async () => {
		const first = await inviteAndSignIn('father@example.com', [childId]);
		const second = await inviteAndSignIn('mother@example.com', [childId, parentId]);
		expect(first.memberIds).toEqual([childId]);
		expect(second.memberIds.sort()).toEqual([childId, parentId].sort());
	});

	it('rejects people who were never invited, or whose invitation was withdrawn', async () => {
		expect(
			await checkLogin(database.db, { email: 'stranger@example.com', emailVerified: true })
		).toEqual({
			ok: false,
			reason: 'not_invited'
		});
		const { id } = await inviteUser(database, owner, {
			email: 'late@example.com',
			displayName: 'Late',
			role: 'client',
			memberIds: [childId]
		});
		await revokeInvitation(database, owner, id);
		expect(
			await checkLogin(database.db, { email: 'late@example.com', emailVerified: true })
		).toEqual({
			ok: false,
			reason: 'not_invited'
		});
	});

	it('gives invited staff their role and an instructor their batches', async () => {
		await inviteUser(database, owner, {
			email: 'teacher@example.com',
			displayName: 'Teacher',
			role: 'instructor',
			memberIds: []
		});
		const userId = await signUp('teacher@example.com');
		await claimInvitation(database, { userId, email: 'teacher@example.com' });
		expect(await loadActor(database.db, userId)).toEqual({
			role: 'instructor',
			userId,
			batchIds: [],
			memberIds: []
		});
	});

	it('refuses a second invitation for someone who already has access', async () => {
		await inviteAndSignIn('father@example.com', [childId]);
		await expect(
			inviteUser(database, owner, {
				email: 'father@example.com',
				displayName: 'x',
				role: 'client',
				memberIds: [childId]
			})
		).rejects.toEqual(new RuleError('already_has_access', 'email'));
	});

	it('turns access off and on, and adjusts what a guardian can see', async () => {
		const guardian = await inviteAndSignIn('father@example.com', [childId]);
		await grantMemberAccess(database, owner, guardian.userId, parentId);
		expect((await loadActor(database.db, guardian.userId))!.memberIds.sort()).toEqual(
			[childId, parentId].sort()
		);
		await revokeMemberAccess(database, owner, guardian.userId, parentId);
		expect((await loadActor(database.db, guardian.userId))!.memberIds).toEqual([childId]);

		await setUserActive(database, owner, guardian.userId, false);
		expect(await loadActor(database.db, guardian.userId)).toBeNull();
		await setUserActive(database, owner, guardian.userId, true);
		expect(await loadActor(database.db, guardian.userId)).not.toBeNull();
	});

	it('lists people and pending invitations for owners only', async () => {
		await inviteAndSignIn('father@example.com', [childId]);
		await inviteUser(database, owner, {
			email: 'p@example.com',
			displayName: 'P',
			role: 'client',
			memberIds: [childId]
		});
		const access = await listAccess(database.db, owner);
		expect(access.people.map((p) => p.email)).toContain('father@example.com');
		expect(access.pending.map((p) => p.email)).toEqual(['p@example.com']);

		const instructor = await createUserWithRole(database, 'instructor');
		await expect(listAccess(database.db, instructor)).rejects.toBeInstanceOf(ForbiddenError);
		await expect(
			inviteUser(database, instructor, {
				email: 'x@example.com',
				displayName: 'x',
				role: 'owner',
				memberIds: []
			})
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('access service: who can be given what', () => {
	it('only gives member access to members and parents (client logins)', async () => {
		const teacher = await createUserWithRole(database, 'instructor');
		await expect(grantMemberAccess(database, owner, teacher.userId, childId)).rejects.toEqual(
			new RuleError('grant_clients_only')
		);
	});

	it('refuses to invite a member or parent without choosing who they can see', async () => {
		await expect(
			inviteUser(database, owner, {
				email: 'nobody@example.test',
				displayName: 'Nobody',
				role: 'client',
				memberIds: []
			})
		).rejects.toEqual(new RuleError('client_needs_member', 'memberIds'));
	});

	it('finishes an invitation on the next sign-in if the first claim did not complete', async () => {
		await inviteUser(database, owner, {
			email: 'late@example.test',
			displayName: 'Late Parent',
			role: 'client',
			memberIds: [childId]
		});
		// The user row exists but the after-create claim never ran.
		const userId = await signUp('late@example.test');
		expect(await loadActor(database.db, userId)).toBeNull();

		const actor = await loadOrClaimActor(database, userId);
		expect(actor).toMatchObject({ role: 'client', memberIds: [childId] });
	});

	it('still keeps switched-off people out', async () => {
		const parent = await inviteAndSignIn('off@example.test', [childId]);
		await setUserActive(database, owner, parent.userId, false, 'Left the studio');
		expect(await loadOrClaimActor(database, parent.userId)).toBeNull();
	});
});
