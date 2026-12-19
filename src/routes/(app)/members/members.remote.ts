import { studioDetails } from '#lib/server/services/studio.ts';
import * as v from 'valibot';
import { error, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { formIssues, guard, requireActor } from '#lib/server/guard.ts';
import {
	getFamily,
	getMember,
	listMembers,
	memberFormChoices,
	registerMember,
	setMemberStatus,
	updateMember,
	type RegisterMemberInput
} from '#lib/server/services/members.ts';
import { can } from '#lib/domain/permissions.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { CATEGORIES } from '#lib/domain/members.ts';

export const getMembers = query(
	v.object({
		search: v.optional(v.string()),
		status: v.optional(v.picklist(['active', 'inactive'])),
		batchId: v.optional(v.pipe(v.string(), v.uuid())),
		category: v.optional(v.picklist(CATEGORIES)),
		gender: v.optional(v.picklist(['female', 'male', 'other'])),
		due: v.optional(v.boolean())
	}),
	async (filter) => {
		const actor = requireActor();
		if (!can(actor, 'member.register')) error(403);
		// The list shows active people unless someone picks Inactive.
		return listMembers(db, actor, {
			...filter,
			status: filter.status ?? 'active',
			due: filter.due ? studioToday() : undefined
		});
	}
);

export const getMemberBatches = query(async () => {
	if (!can(requireActor(), 'member.register')) error(403);
	return db.query.batch.findMany({
		columns: { id: true, name: true },
		orderBy: (batch, { asc }) => [asc(batch.sort), asc(batch.createdAt)]
	});
});

export const getMemberProfile = query(v.pipe(v.string(), v.uuid()), async (id) => {
	const actor = requireActor();
	const [found, studio] = await Promise.all([
		getMember(db, actor, id),
		actor.role === 'client' ? null : studioDetails(db)
	]);
	if (!found) error(404);
	return {
		member: found,
		studioName: studio ? studio.name || 'Heeradhan YogFit' : null,
		canEdit: can(actor, 'member.edit'),
		canSeeNotes: can(actor, 'member.privateNotes'),
		today: studioToday()
	};
});

export const getFamilyProfile = query(v.pipe(v.string(), v.uuid()), async (id) => {
	const actor = requireActor();
	const found = await getFamily(db, actor, id);
	if (!found) error(404);
	return found;
});

/** Everything the add/edit form needs to offer as choices. */
export const getMemberFormOptions = query(async () => {
	const actor = requireActor();
	const today = studioToday();
	return {
		today,
		...(await guard(() => memberFormChoices(db, actor, today))),
		canWriteNotes: can(actor, 'member.privateNotes')
	};
});

const optionalText = v.optional(v.string(), '');

const memberForm = v.object({
	fullName: v.string(),
	phone: optionalText,
	joiningDate: v.string(),
	category: v.picklist(CATEGORIES),
	defaultBatchId: v.string(),
	familyKind: v.optional(v.picklist(['none', 'new', 'existing']), 'none'),
	familyId: optionalText,
	familyName: optionalText,
	guardianKind: v.optional(v.picklist(['member', 'contact']), 'member'),
	guardianMemberId: optionalText,
	guardianName: optionalText,
	guardianPhone: optionalText,
	guardianRelation: optionalText,
	dateOfBirth: optionalText,
	email: optionalText,
	gender: optionalText,
	address: optionalText,
	emergencyName: optionalText,
	emergencyPhone: optionalText,
	privateNote: v.optional(v.string()),
	// Only shown when editing: why the record changed, for the audit log.
	reason: optionalText
});

type MemberForm = v.InferOutput<typeof memberForm>;

/** Service rule fields that are named differently on the form; `guardians` stays form-level. */
const memberIssues = (issue: unknown) => formIssues(issue, memberForm, { family: 'familyName' });

/** Turns the flat form into the service's shape. */
function toInput(data: MemberForm): RegisterMemberInput {
	const family: RegisterMemberInput['family'] =
		data.familyKind === 'new'
			? { kind: 'new', name: data.familyName }
			: data.familyKind === 'existing' && data.familyId
				? { kind: 'existing', familyId: data.familyId }
				: { kind: 'none' };

	const hasGuardian =
		data.guardianKind === 'member'
			? Boolean(data.guardianMemberId)
			: Boolean(data.guardianName || data.guardianPhone);
	const guardians = hasGuardian
		? [
				data.guardianKind === 'member'
					? { guardianMemberId: data.guardianMemberId, relation: data.guardianRelation }
					: { name: data.guardianName, phone: data.guardianPhone, relation: data.guardianRelation }
			]
		: [];

	const gender = ['female', 'male', 'other'].includes(data.gender)
		? (data.gender as 'female' | 'male' | 'other')
		: null;

	return {
		fullName: data.fullName,
		phone: data.phone,
		joiningDate: data.joiningDate,
		category: data.category,
		defaultBatchId: data.defaultBatchId,
		family,
		// Seniors don't need a guardian; ignore anything left in the hidden section.
		guardians: data.category === 'junior' ? guardians : [],
		dateOfBirth: data.dateOfBirth || null,
		email: data.email || null,
		gender,
		address: data.address,
		emergencyName: data.emergencyName,
		emergencyPhone: data.emergencyPhone,
		privateNote: data.privateNote,
		reason: data.reason
	};
}

export const createMember = form(memberForm, async (data, issue) => {
	const actor = requireActor();
	const { id } = await guard(
		() => registerMember(database, actor, toInput(data)),
		memberIssues(issue)
	);
	// Straight on to how they pay, so the fee isn't forgotten (it can be skipped).
	redirect(303, `/members/${id}/plan?new`);
});

export const editMember = form(
	v.object({ ...memberForm.entries, id: v.pipe(v.string(), v.uuid()) }),
	async ({ id, ...data }, issue) => {
		const actor = requireActor();
		await guard(() => updateMember(database, actor, id, toInput(data)), memberIssues(issue));
		redirect(303, `/members/${id}`);
	}
);

export const changeMemberStatus = command(
	v.object({ id: v.pipe(v.string(), v.uuid()), status: v.picklist(['active', 'inactive']) }),
	async ({ id, status }) => {
		const actor = requireActor();
		await guard(() => setMemberStatus(database, actor, id, status));
		void getMemberProfile(id).refresh();
	}
);
