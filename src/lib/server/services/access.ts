import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	classTeacher,
	batch,
	invitation,
	invitationMember,
	member,
	memberGrant,
	user,
	userProfile
} from '../db/schema';
import { matchInvitation, normalizeEmail, type LoginRejection } from '#lib/domain/invitations.ts';
import { isEmail } from '#lib/domain/members.ts';
import type { Actor, Role } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { reachedBy } from './contacts';
import { authorize, RuleError } from './errors';
import { batchIdsForInstructor } from './schedule';

export type InviteInput = {
	email: string;
	displayName: string;
	role: Role;
	/** For clients: which members they may see once signed in. */
	memberIds: string[];
};

const openInvitations = (email: string) =>
	and(
		sql`lower(${invitation.email}) = ${normalizeEmail(email)}`,
		isNull(invitation.acceptedAt),
		isNull(invitation.revokedAt)
	);

export async function inviteUser(database: Database, actor: Actor, input: InviteInput) {
	authorize(actor, input.role === 'owner' ? 'owners.manage' : 'access.manage');
	const email = normalizeEmail(input.email);
	if (!isEmail(email)) throw new RuleError('invalid_email', 'email');
	if (!input.displayName.trim()) throw new RuleError('required', 'displayName');
	// A member/parent login that can see nobody is useless and confusing.
	if (input.role === 'client' && input.memberIds.length === 0) {
		throw new RuleError('client_needs_member', 'memberIds');
	}

	return database.transaction(async (tx) => {
		const [existingUser] = await tx
			.select({ id: user.id })
			.from(user)
			.where(sql`lower(${user.email}) = ${email}`);
		if (existingUser) {
			// Someone who signed in as a member or parent can still be made staff. If their access
			// was turned off it stays off until an owner turns it on.
			const promoted =
				input.role === 'client'
					? []
					: await tx
							.update(userProfile)
							.set({ role: input.role, displayName: input.displayName.trim() })
							.where(and(eq(userProfile.userId, existingUser.id), eq(userProfile.role, 'client')))
							.returning({ id: userProfile.userId });
			if (!promoted.length) throw new RuleError('already_has_access', 'email');
			await audit(tx, actor, {
				action: 'access.promote',
				entity: 'user',
				entityId: existingUser.id,
				data: { email, role: input.role }
			});
			return promoted[0];
		}
		const [pending] = await tx
			.select({ id: invitation.id })
			.from(invitation)
			.where(openInvitations(email));
		if (pending) throw new RuleError('already_invited', 'email');

		const [created] = await tx
			.insert(invitation)
			.values({
				email,
				displayName: input.displayName.trim(),
				role: input.role,
				invitedBy: actor.userId
			})
			.returning({ id: invitation.id });
		const memberIds = input.role === 'client' ? [...new Set(input.memberIds)] : [];
		if (memberIds.length) {
			await tx
				.insert(invitationMember)
				.values(memberIds.map((memberId) => ({ invitationId: created.id, memberId })));
		}
		await audit(tx, actor, {
			action: 'access.invite',
			entity: 'invitation',
			entityId: created.id,
			data: { email, role: input.role, memberIds }
		});
		return created;
	});
}

export async function revokeInvitation(database: Database, actor: Actor, id: string) {
	authorize(actor, 'access.manage');
	await database.transaction(async (tx) => {
		const [invited] = await tx
			.select({ role: invitation.role })
			.from(invitation)
			.where(eq(invitation.id, id));
		if (invited?.role === 'owner') authorize(actor, 'owners.manage');
		await tx
			.update(invitation)
			.set({ revokedAt: new Date() })
			.where(and(eq(invitation.id, id), isNull(invitation.acceptedAt)));
		await audit(tx, actor, { action: 'access.revoke_invite', entity: 'invitation', entityId: id });
	});
}

/**
 * Someone who may sign in without an invitation, or null. Saving an email on a member, or on a
 * kid's guardian, is the permission: it lasts for as long as the email stays saved.
 */
async function memberLogin(db: Db, email: string) {
	const [found] = await db
		.select({
			displayName: sql<string>`coalesce(
				(select full_name from member where lower(email) = ${normalizeEmail(email)}
					order by joining_date, full_name limit 1),
				(select name from member_guardian where lower(email) = ${normalizeEmail(email)}
					order by name limit 1)
			)`
		})
		.from(member)
		.where(reachedBy(email))
		.limit(1);
	if (!found) return null;
	// An owner who cancelled their invitation meant to keep them out.
	const [latest] = await db
		.select({ revokedAt: invitation.revokedAt })
		.from(invitation)
		.where(sql`lower(${invitation.email}) = ${normalizeEmail(email)}`)
		.orderBy(desc(invitation.createdAt))
		.limit(1);
	if (latest?.revokedAt) return null;
	return found;
}

/** Before Better Auth creates a user: may this verified email sign up? */
export async function checkLogin(
	db: Db,
	login: { email: string; emailVerified: boolean }
): Promise<{ ok: true } | { ok: false; reason: LoginRejection }> {
	const candidates = await db.select().from(invitation).where(openInvitations(login.email));
	const match = matchInvitation(login, candidates);
	if (match.ok) return { ok: true };
	if (match.reason === 'not_invited' && (await memberLogin(db, login.email))) return { ok: true };
	return match;
}

/**
 * After Better Auth creates the user: bind the invitation, role and grants to them. Someone
 * let in by a saved email becomes a client, with nothing to bind.
 */
export async function claimInvitation(
	database: Database,
	login: { userId: string; email: string }
) {
	await database.transaction(async (tx) => {
		const candidates = await tx
			.select()
			.from(invitation)
			.where(openInvitations(login.email))
			.for('update');
		const match = matchInvitation({ email: login.email, emailVerified: true }, candidates);
		if (!match.ok) {
			const known = match.reason === 'not_invited' ? await memberLogin(tx, login.email) : null;
			if (!known) throw new RuleError(match.reason);
			await tx
				.insert(userProfile)
				.values({ userId: login.userId, role: 'client', displayName: known.displayName });
			await audit(tx, null, {
				action: 'access.member_login',
				entity: 'user',
				entityId: login.userId,
				data: login
			});
			return;
		}
		const claimed = candidates.find((c) => c.id === match.invitationId)!;

		await tx
			.update(invitation)
			.set({ acceptedAt: new Date(), acceptedUserId: login.userId })
			.where(eq(invitation.id, claimed.id));
		await tx
			.insert(userProfile)
			.values({ userId: login.userId, role: claimed.role, displayName: claimed.displayName });

		const grants = await tx
			.select({ memberId: invitationMember.memberId })
			.from(invitationMember)
			.where(eq(invitationMember.invitationId, claimed.id));
		if (grants.length) {
			await tx.insert(memberGrant).values(
				grants.map((g) => ({
					userId: login.userId,
					memberId: g.memberId,
					grantedBy: claimed.invitedBy
				}))
			);
		}
		await audit(tx, null, {
			action: 'access.claim',
			entity: 'invitation',
			entityId: claimed.id,
			data: login
		});
	});
}

/** The Actor for a signed-in user, or null if they have no (or switched-off) access. */
export async function loadActor(db: Db, userId: string): Promise<Actor | null> {
	const [profile] = await db.select().from(userProfile).where(eq(userProfile.userId, userId));
	if (!profile || !profile.active) return null;
	const actor: Actor = {
		role: profile.role,
		superadmin: profile.superadmin,
		userId,
		batchIds: [],
		memberIds: []
	};
	if (profile.role === 'instructor') {
		[actor.batchIds, actor.standIns] = await Promise.all([
			batchIdsForInstructor(db, userId),
			db
				.select({ batchId: classTeacher.batchId, date: classTeacher.date })
				.from(classTeacher)
				.where(eq(classTeacher.standInUserId, userId))
		]);
	}
	if (profile.role === 'client') {
		const visible = await db
			.select({ id: member.id })
			.from(member)
			.where(
				or(
					sql`${member.id} in (select ${memberGrant.memberId} from ${memberGrant} where ${memberGrant.userId} = ${userId})`,
					reachedBy(
						sql`(select ${user.email} from ${user} where ${user.id} = ${userId} and ${user.emailVerified})`
					)
				)
			);
		actor.memberIds = visible.map((v) => v.id);
		if (!visible.length) {
			// Let in by a saved email that has since been corrected or removed.
			const [invited] = await db
				.select({ id: invitation.id })
				.from(invitation)
				.where(eq(invitation.acceptedUserId, userId))
				.limit(1);
			if (!invited) return null;
		}
	}
	return actor;
}

/**
 * The Actor for a user who is signing in. If their invitation was never bound to them
 * (the first sign-in's claim failed part way), finish the claim now instead of locking
 * them out. People whose access was switched off stay out.
 */
export async function loadOrClaimActor(database: Database, userId: string): Promise<Actor | null> {
	const actor = await loadActor(database.db, userId);
	if (actor) return actor;
	if (await getProfile(database.db, userId)) return null;

	const [signedUp] = await database.db
		.select({ email: user.email, emailVerified: user.emailVerified })
		.from(user)
		.where(eq(user.id, userId));
	if (!signedUp?.emailVerified) return null;
	try {
		await claimInvitation(database, { userId, email: signedUp.email });
	} catch (e) {
		if (e instanceof RuleError) return null;
		throw e;
	}
	return loadActor(database.db, userId);
}

export async function getProfile(db: Db, userId: string) {
	const [profile] = await db.select().from(userProfile).where(eq(userProfile.userId, userId));
	return profile ?? null;
}

export async function setPreferences(
	db: Db,
	userId: string,
	prefs: { locale?: 'en' | 'hi'; defaultDashboard?: 'studio' | 'finance' }
) {
	await db.update(userProfile).set(prefs).where(eq(userProfile.userId, userId));
	await audit(
		db,
		{ userId },
		{ action: 'settings.update', entity: 'user', entityId: userId, data: prefs }
	);
}

export async function grantMemberAccess(
	database: Database,
	actor: Actor,
	userId: string,
	memberId: string
) {
	authorize(actor, 'access.manage');
	await database.transaction(async (tx) => {
		// Staff see members through their role; a grant only means something for a client.
		const [target] = await tx
			.select({ role: userProfile.role })
			.from(userProfile)
			.where(eq(userProfile.userId, userId));
		if (target?.role !== 'client') throw new RuleError('grant_clients_only');
		await tx
			.insert(memberGrant)
			.values({ userId, memberId, grantedBy: actor.userId })
			.onConflictDoNothing();
		await audit(tx, actor, {
			action: 'access.grant',
			entity: 'member',
			entityId: memberId,
			data: { userId }
		});
	});
}

export async function revokeMemberAccess(
	database: Database,
	actor: Actor,
	userId: string,
	memberId: string
) {
	authorize(actor, 'access.manage');
	await database.transaction(async (tx) => {
		await tx
			.delete(memberGrant)
			.where(and(eq(memberGrant.userId, userId), eq(memberGrant.memberId, memberId)));
		await audit(tx, actor, {
			action: 'access.ungrant',
			entity: 'member',
			entityId: memberId,
			data: { userId }
		});
	});
}

/**
 * Holds someone's row while their access changes. Owners are for a superadmin to change, and
 * superadmins only from the studio's computer, so nobody can lock the last one out.
 */
async function lockForChange(tx: Db, actor: Actor, userId: string) {
	const [target] = await tx
		.select({ role: userProfile.role, superadmin: userProfile.superadmin })
		.from(userProfile)
		.where(eq(userProfile.userId, userId))
		.for('update');
	if (!target) throw new RuleError('not_found');
	if (target.role === 'owner') authorize(actor, 'owners.manage');
	if (target.superadmin) throw new RuleError('superadmin_protected');
	return target;
}

/**
 * Takes the owner role away. They become a member or parent, who sees only the people their
 * email is saved for, and can be made staff again by inviting them.
 */
export async function removeOwner(database: Database, actor: Actor, userId: string) {
	authorize(actor, 'owners.manage');
	await database.transaction(async (tx) => {
		const target = await lockForChange(tx, actor, userId);
		if (target.role !== 'owner') throw new RuleError('owner_required');
		await tx.update(userProfile).set({ role: 'client' }).where(eq(userProfile.userId, userId));
		// What they were given before becoming an owner doesn't come back.
		await tx.delete(memberGrant).where(eq(memberGrant.userId, userId));
		// Only staff can be a batch's teacher.
		await tx
			.update(batch)
			.set({ instructorUserId: null })
			.where(eq(batch.instructorUserId, userId));
		await audit(tx, actor, { action: 'access.remove_owner', entity: 'user', entityId: userId });
	});
}

/** For scripts/superadmin.ts only: there is deliberately no way to do this in the app. */
export async function setSuperadmin(database: Database, email: string, superadmin: boolean) {
	await database.transaction(async (tx) => {
		// Locks every superadmin, so two removals at once can't leave none.
		const current = await tx
			.select({ userId: userProfile.userId })
			.from(userProfile)
			.where(eq(userProfile.superadmin, true))
			.for('update');
		const [target] = await tx
			.select({
				userId: userProfile.userId,
				role: userProfile.role,
				active: userProfile.active,
				superadmin: userProfile.superadmin
			})
			.from(userProfile)
			.innerJoin(user, eq(user.id, userProfile.userId))
			.where(sql`lower(${user.email}) = ${normalizeEmail(email)}`);
		if (!target) throw new RuleError('not_found');
		if (target.superadmin === superadmin) return;
		if (superadmin && (target.role !== 'owner' || !target.active)) {
			throw new RuleError('owner_required');
		}
		if (!superadmin && current.length === 1) throw new RuleError('last_superadmin');
		await tx.update(userProfile).set({ superadmin }).where(eq(userProfile.userId, target.userId));
		await audit(tx, null, {
			action: superadmin ? 'access.superadmin_add' : 'access.superadmin_remove',
			entity: 'user',
			entityId: target.userId
		});
	});
}

export async function setUserActive(
	database: Database,
	actor: Actor,
	userId: string,
	active: boolean,
	reason?: string | null
) {
	authorize(actor, 'access.manage');
	if (userId === actor.userId && !active) throw new RuleError('cannot_disable_self');
	await database.transaction(async (tx) => {
		await lockForChange(tx, actor, userId);
		await tx.update(userProfile).set({ active }).where(eq(userProfile.userId, userId));
		await audit(tx, actor, {
			action: active ? 'access.enable' : 'access.disable',
			entity: 'user',
			entityId: userId,
			reason: reason?.trim() || null
		});
	});
}

/** Everyone with access, what they can see, and invitations not yet claimed. */
export async function listAccess(db: Db, actor: Actor) {
	authorize(actor, 'access.manage');
	const [people, grants, byEmail, pending] = await Promise.all([
		db
			.select({
				userId: userProfile.userId,
				displayName: userProfile.displayName,
				role: userProfile.role,
				superadmin: userProfile.superadmin,
				active: userProfile.active,
				email: user.email
			})
			.from(userProfile)
			.innerJoin(user, eq(user.id, userProfile.userId))
			.orderBy(asc(userProfile.role), asc(sql`lower(${userProfile.displayName})`)),
		db
			.select({ userId: memberGrant.userId, memberId: member.id, fullName: member.fullName })
			.from(memberGrant)
			.innerJoin(member, eq(member.id, memberGrant.memberId)),
		db
			.select({ userId: user.id, memberId: member.id, fullName: member.fullName })
			.from(user)
			.innerJoin(member, reachedBy(sql`${user.email}`))
			.where(eq(user.emailVerified, true)),
		db
			.select({
				id: invitation.id,
				email: invitation.email,
				displayName: invitation.displayName,
				role: invitation.role,
				createdAt: invitation.createdAt
			})
			.from(invitation)
			.where(and(isNull(invitation.acceptedAt), isNull(invitation.revokedAt)))
			.orderBy(asc(invitation.createdAt))
	]);

	return {
		people: people.map((p) => {
			// Someone can be seen because of a saved email, because an owner gave access, or both.
			const members = new Map<
				string,
				{ memberId: string; fullName: string; byEmail: boolean; given: boolean }
			>();
			const add = (rows: typeof grants, how: { byEmail: true } | { given: true }) => {
				for (const { userId, ...row } of rows) {
					if (userId !== p.userId) continue;
					const before = members.get(row.memberId) ?? { ...row, byEmail: false, given: false };
					members.set(row.memberId, { ...before, ...how });
				}
			};
			add(byEmail, { byEmail: true });
			add(grants, { given: true });
			return { ...p, members: [...members.values()] };
		}),
		pending
	};
}
