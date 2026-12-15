import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	if (!locals.user) redirect(303, '/login');
	if (!locals.actor || !locals.profile) redirect(303, '/login?error=access_revoked');
	if (!locals.profile.locale) redirect(303, '/welcome');
	return {
		role: locals.actor.role,
		userId: locals.actor.userId,
		displayName: locals.profile.displayName,
		defaultDashboard: locals.profile.defaultDashboard
	};
};
