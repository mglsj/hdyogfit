import {
	AUTH_PROVIDER,
	BETTER_AUTH_SECRET,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	ORIGIN
} from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { logError } from '#lib/server/error-log.ts';
import { database, db } from '#lib/server/db/index.ts';
import * as schema from '#lib/server/db/schema.ts';
import {
	apiKeyPlugin,
	CLOSED_AUTH_PATHS,
	localSignInPlugin,
	socialProviders
} from '#lib/server/auth-options.ts';
import { checkLogin, claimInvitation, loadOrClaimActor } from '#lib/server/services/access.ts';

const providerEnv = {
	AUTH_PROVIDER,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	ORIGIN
};

export const authProvider = AUTH_PROVIDER;

/** Lets work finish after the response on Cloudflare; elsewhere it simply runs on. */
function runAfterResponse(promise: Promise<unknown>) {
	const settled = promise.catch((e: unknown) => logError('background sign-in task failed', e));
	try {
		const ctx = getRequestEvent().platform?.ctx;
		ctx?.waitUntil(settled);
	} catch {
		// Not inside a request (scripts, tests): nothing to extend.
	}
}

/**
 * Built on first use, inside a request. Building it while the Worker module loads (global scope)
 * starts Better Auth's async setup where Cloudflare forbids network calls, timers and random values.
 */
function createAuth() {
	return betterAuth({
		baseURL: ORIGIN,
		secret: BETTER_AUTH_SECRET,
		disabledPaths: CLOSED_AUTH_PATHS,
		logger: {
			level: 'error',
			// Its messages can quote a failed query, so only what kind of problem it was is kept.
			log: (_level, message, ...details) =>
				logError(
					`sign-in: ${String(message).split(/[\n:]/)[0].slice(0, 100)}`,
					details.find((d) => d instanceof Error)
				)
		},
		database: drizzleAdapter(db, { provider: 'pg', schema }),
		advanced: {
			database: { generateId: 'uuid' },
			// Cleanup and similar work runs after the response is sent (Cloudflare waitUntil).
			backgroundTasks: { handler: runAfterResponse }
		},
		session: {
			expiresIn: 60 * 60 * 24 * 60,
			updateAge: 60 * 60 * 24,
			// A signed cookie holds the session for 5 minutes, saving a database round trip on
			// most page loads. Access is still checked on every request: hooks.server.ts loads
			// the person's role from the database, so switching someone off takes effect at once.
			cookieCache: { enabled: true, maxAge: 5 * 60 }
		},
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
						try {
							await claimInvitation(database, { userId: user.id, email: user.email });
						} catch (e) {
							// The user row already exists. Don't fail the sign-in here: the session
							// hook below retries the claim, so a hiccup can't lock them out for good.
							logError('claiming an invitation failed; it is tried again at sign-in', e);
						}
					}
				}
			},
			session: {
				create: {
					// Switched-off people can't sign back in; an unfinished invitation is finished here.
					before: async (session) => {
						if (!(await loadOrClaimActor(database, session.userId))) return false;
					}
				}
			}
		},
		plugins: [
			localSignInPlugin(providerEnv),
			apiKeyPlugin(),
			sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
		]
	});
}

let instance: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
	return (instance ??= createAuth());
}
