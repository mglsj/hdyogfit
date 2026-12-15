import { describe, expect, it } from 'vitest';
import { matchInvitation, normalizeEmail } from './invitations';

const invite = (id: string, email: string, extra: object = {}) => ({
	id,
	email,
	acceptedAt: null,
	revokedAt: null,
	...extra
});

describe('matchInvitation', () => {
	it('matches a verified email to its pending invitation, ignoring case and spaces', () => {
		const result = matchInvitation({ email: ' Parent@Example.com ', emailVerified: true }, [
			invite('i1', 'parent@example.com')
		]);
		expect(result).toEqual({ ok: true, invitationId: 'i1' });
	});

	it('rejects an unverified email even when invited', () => {
		const result = matchInvitation({ email: 'parent@example.com', emailVerified: false }, [
			invite('i1', 'parent@example.com')
		]);
		expect(result).toEqual({ ok: false, reason: 'email_unverified' });
	});

	it('rejects someone who was never invited', () => {
		const result = matchInvitation({ email: 'stranger@example.com', emailVerified: true }, [
			invite('i1', 'parent@example.com')
		]);
		expect(result).toEqual({ ok: false, reason: 'not_invited' });
	});

	it('ignores revoked and already-used invitations', () => {
		const result = matchInvitation({ email: 'parent@example.com', emailVerified: true }, [
			invite('i1', 'parent@example.com', { revokedAt: new Date() }),
			invite('i2', 'parent@example.com', { acceptedAt: new Date() })
		]);
		expect(result).toEqual({ ok: false, reason: 'not_invited' });
	});

	it('rejects an ambiguous match instead of guessing', () => {
		const result = matchInvitation({ email: 'parent@example.com', emailVerified: true }, [
			invite('i1', 'parent@example.com'),
			invite('i2', 'PARENT@example.com')
		]);
		expect(result).toEqual({ ok: false, reason: 'ambiguous' });
	});
});

describe('normalizeEmail', () => {
	it('lowercases and trims', () => {
		expect(normalizeEmail('  A@B.Com ')).toBe('a@b.com');
	});
});
