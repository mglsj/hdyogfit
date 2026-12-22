import { fail, redirect } from '@sveltejs/kit';
import { getAuth, authProvider } from '#lib/server/auth.ts';
import { LOCAL_PROVIDER_ID } from '#lib/server/auth-options.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.actor) redirect(303, '/');
	return {
		error: url.searchParams.get('error'),
		provider: authProvider
	};
};

export const actions: Actions = {
	default: async () => {
		const callback = {
			callbackURL: '/',
			errorCallbackURL: '/login',
			newUserCallbackURL: '/welcome'
		};
		const provider = authProvider === 'local' ? LOCAL_PROVIDER_ID : 'google';
		const result = await getAuth().api.signInSocial({ body: { provider, ...callback } });
		// The sign-in page belongs to Google (or the local stand-in), so it is an external redirect.
		if (result.url) redirect(303, result.url, { external: true });
		return fail(400);
	}
};
