import {
	AUTH_PROVIDER,
	BETTER_AUTH_SECRET,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	OIDC_CLIENT_ID,
	OIDC_CLIENT_SECRET,
	OIDC_DISCOVERY_URL,
	ORIGIN
} from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import * as schema from '#lib/server/db/schema.ts';
import { oidcPlugin, socialProviders } from '#lib/server/auth-options.ts';
import { checkLogin, claimInvitation, loadActor } from '#lib/server/services/access.ts';

const providerEnv = {
	AUTH_PROVIDER,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	OIDC_DISCOVERY_URL,
	OIDC_CLIENT_ID,
	OIDC_CLIENT_SECRET
};

export const authProvider = AUTH_PROVIDER;

export const auth = betterAuth({
	baseURL: ORIGIN,
	secret: BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'pg', schema }),
	advanced: { database: { generateId: 'uuid' } },
	session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
	// A different Google account with the same email must not take over a login.
	account: { accountLinking: { enabled: false } },
	socialProviders: socialProviders(providerEnv),
	databaseHooks: {
		user: {
			create: {
				// Only an owner-issued invitation lets a verified email sign up.
				before: async (user) => {
					// Returning false makes Better Auth send them back to /login?error=…
					const result = await checkLogin(db, {
						email: user.email,
						emailVerified: user.emailVerified
					});
					if (!result.ok) return false;
				},
				after: async (user) => {
					await claimInvitation(database, { userId: user.id, email: user.email });
				}
			}
		},
		session: {
			create: {
				// Switched-off people can't sign back in.
				before: async (session) => {
					if (!(await loadActor(db, session.userId))) return false;
				}
			}
		}
	},
	plugins: [
		oidcPlugin(providerEnv),
		sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
	]
});
