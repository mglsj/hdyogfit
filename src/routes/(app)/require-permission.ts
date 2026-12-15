import { error } from '@sveltejs/kit';
import { can, type Action } from '#lib/domain/permissions.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * Layout guard for sections only some roles may open, using the same permission rules as
 * the services. Remote functions still check again before every read or change.
 */
export function requirePermission({ locals }: { locals: App.Locals }, action: Action) {
	if (!locals.actor || !can(locals.actor, action)) error(403, m.not_allowed());
}
