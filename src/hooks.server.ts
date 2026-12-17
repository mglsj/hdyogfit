import { building } from '$app/env';
import { getAuth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { getProfile, loadActor } from '#lib/server/services/access.ts';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { redirect } from '@sveltejs/kit';
import { type Handle, sequence } from '@sveltejs/kit/hooks';
import { cookieName, getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';

const handleAuth: Handle = async ({ event, resolve }) => {
	const session = await getAuth().api.getSession({ headers: event.request.headers });

	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
		const [actor, profile] = await Promise.all([
			loadActor(db, session.user.id),
			getProfile(db, session.user.id)
		]);
		if (actor && profile) {
			event.locals.actor = actor;
			event.locals.profile = {
				displayName: profile.displayName,
				locale: profile.locale,
				defaultDashboard: profile.defaultDashboard
			};
			// Follow the language the person chose, on whichever phone they use.
			const isPageLoad = event.request.method === 'GET' && !event.url.pathname.startsWith('/api/');
			if (profile.locale && event.cookies.get(cookieName) !== profile.locale && isPageLoad) {
				event.cookies.set(cookieName, profile.locale, {
					path: '/',
					maxAge: 60 * 60 * 24 * 400,
					httpOnly: false,
					sameSite: 'lax'
				});
				redirect(303, event.url.pathname + event.url.search);
			}
		}
	}

	return svelteKitHandler({ event, resolve, auth: getAuth(), building });
};

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});

export const handle: Handle = sequence(handleAuth, handleParaglide);
