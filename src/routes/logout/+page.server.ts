import { redirect } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/');

export const actions: Actions = {
	default: async ({ request }) => {
		await getAuth().api.signOut({ headers: request.headers });
		redirect(303, '/login');
	}
};
