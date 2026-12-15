export type PendingInvitation = {
	id: string;
	email: string;
	acceptedAt: Date | null;
	revokedAt: Date | null;
};

export type LoginRejection = 'email_unverified' | 'not_invited' | 'ambiguous' | 'access_revoked';

export type InvitationMatch =
	| { ok: true; invitationId: string }
	| { ok: false; reason: Exclude<LoginRejection, 'access_revoked'> };

export function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

/** Decides whether a first-time login may claim an invitation. Never guesses. */
export function matchInvitation(
	login: { email: string; emailVerified: boolean },
	invitations: PendingInvitation[]
): InvitationMatch {
	if (!login.emailVerified) return { ok: false, reason: 'email_unverified' };
	const email = normalizeEmail(login.email);
	const matches = invitations.filter(
		(i) => !i.acceptedAt && !i.revokedAt && normalizeEmail(i.email) === email
	);
	if (matches.length === 0) return { ok: false, reason: 'not_invited' };
	if (matches.length > 1) return { ok: false, reason: 'ambiguous' };
	return { ok: true, invitationId: matches[0].id };
}
