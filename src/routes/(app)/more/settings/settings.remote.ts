import * as v from 'valibot';
import { form, getRequestEvent, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requireActor } from '#lib/server/guard.ts';
import { setPreferences } from '#lib/server/services/access.ts';
import { cookieName } from '#lib/paraglide/runtime.js';

export const getSettings = query(() => {
	const actor = requireActor();
	const { locals } = getRequestEvent();
	return { role: actor.role, locale: locals.profile?.locale ?? 'en' };
});

export const saveSettings = form(
	v.object({
		locale: v.picklist(['en', 'hi'])
	}),
	async ({ locale }) => {
		const actor = requireActor();
		await setPreferences(db, actor.userId, { locale });
		getRequestEvent().cookies.set(cookieName, locale, {
			path: '/',
			maxAge: 60 * 60 * 24 * 400,
			httpOnly: false,
			sameSite: 'lax'
		});
		return { saved: true };
	}
);
