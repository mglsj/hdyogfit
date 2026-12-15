import { m } from '#lib/paraglide/messages.js';
import type { Role } from '#lib/domain/permissions.ts';

export const roleShort = (role: Role) =>
	role === 'owner'
		? m.role_owner_short()
		: role === 'instructor'
			? m.role_instructor_short()
			: m.role_client_short();
