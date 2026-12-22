import * as v from 'valibot';
import { error, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guard, guardCall, requireActor } from '#lib/server/guard.ts';
import {
	grantMemberAccess,
	inviteUser,
	listAccess,
	removeOwner,
	revokeInvitation,
	revokeMemberAccess,
	setUserActive
} from '#lib/server/services/access.ts';
import { can } from '#lib/domain/permissions.ts';
import { listMembers } from '#lib/server/services/members.ts';

const uuid = v.pipe(v.string(), v.uuid());

export const getAccess = query(async () => {
	const actor = requireActor();
	return guard(() => listAccess(db, actor));
});

export const getPerson = query(uuid, async (userId) => {
	const actor = requireActor();
	const { people } = await guard(() => listAccess(db, actor));
	const person = people.find((p) => p.userId === userId);
	if (!person) error(404);
	const members = await listMembers(db, actor, {});
	return {
		person,
		/** Owners are for a superadmin to change; superadmins, for nobody in the app. */
		canChange:
			userId !== actor.userId &&
			!person.superadmin &&
			(person.role !== 'owner' || can(actor, 'owners.manage')),
		otherMembers: members
			.filter((m) => !person.members.some((g) => g.given && g.memberId === m.id))
			.map((m) => ({ id: m.id, fullName: m.fullName }))
	};
});

export const getInviteOptions = query(async () => {
	const actor = requireActor();
	const members = await listMembers(db, actor, {});
	return members.map((m) => ({ id: m.id, fullName: m.fullName, familyName: m.familyName }));
});

export const invite = form(
	v.object({
		displayName: v.pipe(v.string(), v.trim(), v.nonEmpty()),
		email: v.pipe(v.string(), v.trim(), v.nonEmpty()),
		role: v.picklist(['owner', 'instructor', 'client']),
		memberIds: v.optional(v.array(uuid), [])
	}),
	async (data, issue) => {
		const actor = requireActor();
		await guard(() => inviteUser(database, actor, data), issue);
		redirect(303, '/more/access?invited=1');
	}
);

export const cancelInvite = command(uuid, async (id) => {
	const actor = requireActor();
	await guardCall(() => revokeInvitation(database, actor, id));
	void getAccess().refresh();
});

export const setAccessOn = command(
	v.object({ userId: uuid, active: v.boolean() }),
	async ({ userId, active }) => {
		const actor = requireActor();
		await guardCall(() => setUserActive(database, actor, userId, active));
		void getPerson(userId).refresh();
	}
);

export const takeOwnerRole = command(uuid, async (userId) => {
	const actor = requireActor();
	await guardCall(() => removeOwner(database, actor, userId));
	void getPerson(userId).refresh();
	void getAccess().refresh();
});

export const giveMemberAccess = form(
	v.object({ userId: uuid, memberId: uuid }),
	async ({ userId, memberId }) => {
		const actor = requireActor();
		await guard(() => grantMemberAccess(database, actor, userId, memberId));
		void getPerson(userId).refresh();
	}
);

export const removeMemberAccess = command(
	v.object({ userId: uuid, memberId: uuid }),
	async ({ userId, memberId }) => {
		const actor = requireActor();
		await guard(() => revokeMemberAccess(database, actor, userId, memberId));
		void getPerson(userId).refresh();
	}
);
