import { redirect } from '@sveltejs/kit';
import { SIDEBAR_COOKIE_NAME } from '#lib/components/ui/sidebar/constants.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, cookies }) => {
	if (!locals.user) redirect(303, '/login');
	if (!locals.actor || !locals.profile) redirect(303, '/login?error=access_revoked');
	if (!locals.profile.locale) redirect(303, '/welcome');
	return {
		role: locals.actor.role,
		superadmin: locals.actor.superadmin === true,
		userId: locals.actor.userId,
		displayName: locals.profile.displayName,
		defaultDashboard: locals.profile.defaultDashboard,
		// The tablet/desktop sidebar stays as it was left (shown or folded to icons).
		sidebarOpen: cookies.get(SIDEBAR_COOKIE_NAME) !== 'false'
	};
};
