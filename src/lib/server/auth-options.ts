import { genericOAuth } from 'better-auth/plugins/generic-oauth';

export type AuthProviderEnv = {
	AUTH_PROVIDER: 'google' | 'oidc';
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	OIDC_DISCOVERY_URL?: string;
	OIDC_CLIENT_ID?: string;
	OIDC_CLIENT_SECRET?: string;
};

/** The id the login button passes to Better Auth for the OIDC stand-in. */
export const OIDC_PROVIDER_ID = 'dex';

/**
 * Sign-in is Google only (or a stand-in OIDC provider locally). No passwords,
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

/** Always installed so the API is typed; it has no providers unless AUTH_PROVIDER is `oidc`. */
export function oidcPlugin(env: AuthProviderEnv) {
	return genericOAuth({
		config:
			env.AUTH_PROVIDER === 'oidc'
				? [
						{
							providerId: OIDC_PROVIDER_ID,
							discoveryUrl: env.OIDC_DISCOVERY_URL ?? '',
							clientId: env.OIDC_CLIENT_ID ?? '',
							clientSecret: env.OIDC_CLIENT_SECRET,
							scopes: ['openid', 'email', 'profile'],
							pkce: true
						}
					]
				: []
	});
}
