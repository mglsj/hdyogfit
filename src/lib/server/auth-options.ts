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
