import { apiKey } from '@better-auth/api-key';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { localSignInUrl } from './local-sign-in-url.ts';

export type AuthProviderEnv = {
	AUTH_PROVIDER: 'google' | 'local';
	ORIGIN: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
};

/** The id the login button passes to Better Auth for the stand-in on this computer. */
export const LOCAL_PROVIDER_ID = 'local';

/**
 * Sign-in is Google only (or scripts/local-sign-in.ts on a developer's computer). No passwords,
 * no self sign-up beyond claiming an owner-issued invitation.
 */
export function socialProviders(env: AuthProviderEnv) {
	if (env.AUTH_PROVIDER !== 'google') return {};
	return {
		google: {
			clientId: env.GOOGLE_CLIENT_ID ?? '',
			clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
			prompt: 'select_account' as const
		}
	};
}

/**
 * Always installed so the API is typed; it has no providers unless AUTH_PROVIDER is `local`.
 * The endpoints are spelled out rather than discovered: discovery would run while the Worker
 * starts, where Cloudflare forbids network calls.
 */
export function localSignInPlugin(env: Pick<AuthProviderEnv, 'AUTH_PROVIDER' | 'ORIGIN'>) {
	if (env.AUTH_PROVIDER !== 'local') return genericOAuth({ config: [] });
	const url = localSignInUrl(env.ORIGIN);
	return genericOAuth({
		config: [
			{
				providerId: LOCAL_PROVIDER_ID,
				authorizationUrl: `${url}/auth`,
				tokenUrl: `${url}/token`,
				userInfoUrl: `${url}/userinfo`,
				accountSubject: ({ profile }) => String(profile.sub),
				clientId: 'hdyogfit',
				scopes: ['openid', 'email', 'profile']
			}
		]
	});
}

/** Every key starts with this, so one pasted somewhere by mistake is easy to recognise. */
export const KEY_PREFIX = 'hdyog_';

/** API keys for Claude (services/api-keys.ts). Only a scrambled copy of each is stored. */
export function apiKeyPlugin() {
	return apiKey({
		defaultPrefix: KEY_PREFIX,
		startingCharactersConfig: { shouldStore: true, charactersLength: KEY_PREFIX.length + 4 },
		requireName: true,
		rateLimit: { enabled: true, timeWindow: 60_000, maxRequests: 120 },
		// A key is never a sign-in: it opens the MCP address and nothing else.
		enableSessionForAPIKeys: false
	});
}

/** The plugin's own web addresses let anyone signed in make a key, so none of them is served. */
export const CLOSED_AUTH_PATHS = ['create', 'get', 'update', 'delete', 'list'].map(
	(name) => `/api-key/${name}`
);
