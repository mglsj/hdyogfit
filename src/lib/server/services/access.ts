import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { invitation, invitationMember, member, memberGrant, user, userProfile } from '../db/schema';
import { matchInvitation, normalizeEmail, type LoginRejection } from '#lib/domain/invitations.ts';
import type { Actor, Role } from '#lib/domain/permissions.ts';
import { audit } from './audit';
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
	authorize(actor, 'access.manage');
	const email = normalizeEmail(input.email);
	if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new RuleError('invalid_email', 'email');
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
		if (existingUser) throw new RuleError('already_has_access', 'email');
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
		await tx
			.update(invitation)
			.set({ revokedAt: new Date() })
			.where(and(eq(invitation.id, id), isNull(invitation.acceptedAt)));
		await audit(tx, actor, { action: 'access.revoke_invite', entity: 'invitation', entityId: id });
	});
}

/** Before Better Auth creates a user: may this verified email sign up? */
export async function checkLogin(
	db: Db,
	login: { email: string; emailVerified: boolean }
): Promise<{ ok: true } | { ok: false; reason: LoginRejection }> {
	const candidates = await db.select().from(invitation).where(openInvitations(login.email));
	const match = matchInvitation(login, candidates);
	return match.ok ? { ok: true } : match;
}

/** After Better Auth creates the user: bind the invitation, role and grants to them. */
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
		if (!match.ok) throw new RuleError(match.reason);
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
	const actor: Actor = { role: profile.role, userId, batchIds: [], memberIds: [] };
	if (profile.role === 'instructor') actor.batchIds = await batchIdsForInstructor(db, userId);
	if (profile.role === 'client') {
		const grants = await db
			.select({ memberId: memberGrant.memberId })
			.from(memberGrant)
			.where(eq(memberGrant.userId, userId));
		actor.memberIds = grants.map((g) => g.memberId);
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
	const [people, grants, pending] = await Promise.all([
		db
			.select({
				userId: userProfile.userId,
				displayName: userProfile.displayName,
				role: userProfile.role,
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
		people: people.map((p) => ({ ...p, members: grants.filter((g) => g.userId === p.userId) })),
		pending
	};
}
