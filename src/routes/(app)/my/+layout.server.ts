import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { LayoutServerLoad } from './$types';

/** The family portal is for signed-in families; staff use the studio pages. */
export const load: LayoutServerLoad = ({ locals }) => {
	if (locals.actor?.role !== 'client') error(403, m.not_allowed());
};
