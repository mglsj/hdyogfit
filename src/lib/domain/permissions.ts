export const ROLES = ['owner', 'instructor', 'client'] as const;
export type Role = (typeof ROLES)[number];

/** Who is acting, with the scope the server loaded for them. */
export type Actor = {
	role: Role;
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
	| 'schedule.manage'
	| 'packages.manage'
	| 'backup.download'
	| 'finance.view'
	/** Take a batch's attendance (pass the batch id). */
	| 'attendance.mark'
	/** Memberships, renewals and charges. */
	| 'billing.manage'
	/** Bringing the Excel ledger into the app. Owners only. */
	| 'import.manage';

/** The single source of truth for who may do what (docs/PERMISSIONS.md). */
export function can(
	actor: Actor,
	action: Action,
	member?: MemberTarget,
	batchId?: string
): boolean {
	if (actor.role === 'owner') return true;

	switch (action) {
		case 'member.register':
			return actor.role === 'instructor';
		case 'member.view':
			if (!member) return false;
			if (actor.role === 'instructor') {
				return member.defaultBatchId !== null && actor.batchIds.includes(member.defaultBatchId);
			}
			return actor.memberIds.includes(member.memberId);
		case 'attendance.mark':
			return (
				actor.role === 'instructor' && batchId !== undefined && actor.batchIds.includes(batchId)
			);
		default:
			return false;
	}
}
