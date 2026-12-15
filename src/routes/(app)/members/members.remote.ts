import * as v from 'valibot';
import { error, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { formIssues, guard, requireActor } from '#lib/server/guard.ts';
import {
	getFamily,
	getMember,
	listFamilies,
	listMembers,
	registerMember,
	setMemberStatus,
	updateMember,
	type RegisterMemberInput
} from '#lib/server/services/members.ts';
import { listBatches } from '#lib/server/services/schedule.ts';
import { can } from '#lib/domain/permissions.ts';
import { studioToday } from '#lib/domain/calendar.ts';

export const getMembers = query(
	v.object({ search: v.optional(v.string()) }),
	async ({ search }) => {
		const actor = requireActor();
		return listMembers(db, actor, { search });
	}
);

export const getMemberProfile = query(v.pipe(v.string(), v.uuid()), async (id) => {
	const actor = requireActor();
	const found = await getMember(db, actor, id);
	if (!found) error(404);
	return {
		member: found,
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
	const [batches, families, members] = await Promise.all([
		listBatches(db),
		guard(() => listFamilies(db, actor)),
		listMembers(db, actor, {})
	]);
	const today = studioToday();
	return {
		today,
		batches: batches
			.filter((b) => !b.activeUntil || b.activeUntil >= today)
			.map((b) => ({ id: b.id, name: b.name, eligibility: b.eligibility })),
		families,
		guardianCandidates: members
			.filter((m) => m.category === 'senior')
			.map((m) => ({ id: m.id, fullName: m.fullName })),
		canWriteNotes: can(actor, 'member.privateNotes')
	};
});

const optionalText = v.optional(v.string(), '');

const memberForm = v.object({
	fullName: v.string(),
	phone: v.string(),
	joiningDate: v.string(),
	category: v.picklist(['junior', 'senior']),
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
	privateNote: v.optional(v.string())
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
		privateNote: data.privateNote
	};
}

export const createMember = form(memberForm, async (data, issue) => {
	const actor = requireActor();
	const { id } = await guard(
		() => registerMember(database, actor, toInput(data)),
		memberIssues(issue)
	);
	redirect(303, `/members/${id}`);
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
