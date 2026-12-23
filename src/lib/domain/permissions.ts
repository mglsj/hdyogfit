export const ROLES = ['owner', 'instructor', 'client'] as const;
export type Role = (typeof ROLES)[number];

/** Who is acting, with the scope the server loaded for them. */
export type Actor = {
	role: Role;
	/** An owner who also looks after other owners, backups and the activity log. */
	superadmin?: boolean;
	userId: string;
	/** Batches an instructor is assigned to. */
	batchIds: string[];
	/** Single classes an instructor takes for another teacher. */
	standIns?: { batchId: string; date: string }[];
	/** Members a client was explicitly granted access to. */
	memberIds: string[];
	/** Set when Claude acts for them with an API key: what is closed to every key stays closed. */
	via?: { keyId: string; name: string };
};

export type MemberTarget = { memberId: string; defaultBatchId: string | null };

export type Action =
	| 'member.register'
	/** Opening the members pages; whose records show there is up to member.view. */
	| 'member.browse'
	| 'member.view'
	| 'member.edit'
	/** Reading health notes. Writing them is part of editing. */
	| 'member.privateNotes'
	| 'access.manage'
	/** Adding, switching off and removing owners. */
	| 'owners.manage'
	| 'schedule.manage'
	/** Teachers' own attendance and pay. */
	| 'teachers.manage'
	| 'packages.manage'
	| 'backup.download'
	| 'finance.view'
	| 'activity.view'
	/** Making and switching off the API keys Claude uses. */
	| 'keys.manage'
	/** Take a class's attendance (pass the batch id and the day). */
	| 'attendance.mark'
	/** Memberships, renewals and charges. */
	| 'billing.manage'
	/** Fixing a past day on someone's attendance calendar. */
	| 'attendance.correct';

/** What even an owner may not do, unless they are a superadmin. */
const SUPERADMIN_ONLY: readonly Action[] = [
	'owners.manage',
	'backup.download',
	'activity.view',
	'keys.manage'
];

/** Never open to an API key, whoever made it: logins, whole copies of the data, health notes. */
const CLOSED_TO_KEYS: readonly Action[] = [
	'access.manage',
	'owners.manage',
	'keys.manage',
	'backup.download',
	'member.privateNotes'
];

const teaches = (actor: Actor, member: MemberTarget) =>
	member.defaultBatchId !== null && actor.batchIds.includes(member.defaultBatchId);

/** The single source of truth for who may do what (docs/PERMISSIONS.md). */
export function can(
	actor: Actor,
	action: Action,
	member?: MemberTarget,
	batchId?: string,
	date?: string
): boolean {
	if (actor.via && CLOSED_TO_KEYS.includes(action)) return false;
	if (actor.role === 'owner') {
		return actor.superadmin === true || !SUPERADMIN_ONLY.includes(action);
	}

	switch (action) {
		case 'member.browse':
			return actor.role === 'instructor';
		case 'member.view':
			if (!member) return false;
			// Instructors see their own batches; clients see the people granted to them.
			return actor.role === 'instructor'
				? teaches(actor, member)
				: actor.memberIds.includes(member.memberId);
		case 'member.privateNotes':
			// They help a teacher keep someone with an injury safe.
			return actor.role === 'instructor' && member !== undefined && teaches(actor, member);
		case 'attendance.mark':
			// Their own batches, and a class they take for someone else on that day only.
			return (
				actor.role === 'instructor' &&
				batchId !== undefined &&
				(actor.batchIds.includes(batchId) ||
					(actor.standIns ?? []).some((s) => s.batchId === batchId && s.date === date))
			);
		default:
			return false;
	}
}
