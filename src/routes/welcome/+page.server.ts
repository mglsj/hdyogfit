import { redirect } from '@sveltejs/kit';
import { cookieName } from '#lib/paraglide/runtime.js';
import { db } from '#lib/server/db/index.ts';
import { setPreferences } from '#lib/server/services/access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!locals.actor) redirect(303, '/login');
};

export const actions: Actions = {
	default: async ({ locals, request, cookies }) => {
		if (!locals.actor) redirect(303, '/login');
		const locale = (await request.formData()).get('locale') === 'hi' ? 'hi' : 'en';
		await setPreferences(db, locals.actor.userId, { locale });
		cookies.set(cookieName, locale, {
			path: '/',
			maxAge: 60 * 60 * 24 * 400,
			httpOnly: false,
			sameSite: 'lax'
		});
		redirect(303, '/');
	}
};
