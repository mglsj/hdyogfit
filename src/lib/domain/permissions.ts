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
	/** Members a client was explicitly granted access to. */
	memberIds: string[];
};

export type MemberTarget = { memberId: string; defaultBatchId: string | null };

export type Action =
	| 'member.register'
	| 'member.view'
	| 'member.edit'
	| 'member.privateNotes'
	| 'access.manage'
	/** Adding, switching off and removing owners. */
	| 'owners.manage'
	| 'schedule.manage'
	| 'packages.manage'
	| 'backup.download'
	| 'finance.view'
	| 'activity.view'
	/** Take a batch's attendance (pass the batch id). */
	| 'attendance.mark'
	/** Memberships, renewals and charges. */
	| 'billing.manage'
	/** Fixing a past day on someone's attendance calendar. */
	| 'attendance.correct';

/** What even an owner may not do, unless they are a superadmin. */
const SUPERADMIN_ONLY: readonly Action[] = ['owners.manage', 'backup.download', 'activity.view'];

/** The single source of truth for who may do what (docs/PERMISSIONS.md). */
export function can(
	actor: Actor,
	action: Action,
	member?: MemberTarget,
	batchId?: string
): boolean {
	if (actor.role === 'owner') {
		return actor.superadmin === true || !SUPERADMIN_ONLY.includes(action);
	}

	switch (action) {
		case 'member.view':
			// Instructors only take attendance; clients see the people granted to them.
			return (
				actor.role === 'client' && member !== undefined && actor.memberIds.includes(member.memberId)
			);
		case 'attendance.mark':
			return (
				actor.role === 'instructor' && batchId !== undefined && actor.batchIds.includes(batchId)
			);
		default:
			return false;
	}
}
