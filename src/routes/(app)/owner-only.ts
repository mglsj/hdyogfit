import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';

/** Layout guard for owner-only sections. Remote functions check permissions again. */
export function ownerOnly({ locals }: { locals: App.Locals }) {
	if (locals.actor?.role !== 'owner') error(403, m.not_allowed());
}
