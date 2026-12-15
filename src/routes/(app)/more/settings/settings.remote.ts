import * as v from 'valibot';
import { form, getRequestEvent, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requireActor } from '#lib/server/guard.ts';
import { setPreferences } from '#lib/server/services/access.ts';
import { cookieName } from '#lib/paraglide/runtime.js';

export const getSettings = query(() => {
	const actor = requireActor();
	const { locals } = getRequestEvent();
	return {
		role: actor.role,
		locale: locals.profile?.locale ?? 'en',
		defaultDashboard: locals.profile?.defaultDashboard ?? 'studio'
	};
});

export const saveSettings = form(
	v.object({
		locale: v.picklist(['en', 'hi']),
		defaultDashboard: v.optional(v.picklist(['studio', 'finance']))
	}),
	async ({ locale, defaultDashboard }) => {
		const actor = requireActor();
		// Only owners see the money dashboard, so only they choose which opens first.
		await setPreferences(db, actor.userId, {
			locale,
			...(actor.role === 'owner' && defaultDashboard ? { defaultDashboard } : {})
		});
		getRequestEvent().cookies.set(cookieName, locale, {
			path: '/',
			maxAge: 60 * 60 * 24 * 400,
			httpOnly: false,
			sameSite: 'lax'
		});
		return { saved: true };
	}
);
