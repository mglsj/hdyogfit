import { defineEnvVars } from '@sveltejs/kit/env';
import * as v from 'valibot';

const optional = (value: string | undefined) => (value ? value : undefined);

export const variables = defineEnvVars({
	BACKUP_PUBLIC_KEY: {
		description: 'Public RSA-OAEP JWK for encrypted studio backups.',
		schema: optional
	},
	DATABASE_URL: {
		description:
			'Neon connection string. Locally: postgres://postgres:postgres@db.localtest.me:5432/hdyogfit (see docker-compose.yml).'
	},
	ORIGIN: {
		description: 'The app origin (base URL), e.g. `http://localhost:5173`.'
	},
	BETTER_AUTH_SECRET: {
		description: 'Secret used to sign sessions. At least 32 random characters.'
	},
	AUTH_PROVIDER: {
		description:
			'`google` in production. `oidc` for any OpenID Connect provider, such as the local Dex stand-in.',
		schema: v.optional(v.picklist(['google', 'oidc']), 'google')
	},
	GOOGLE_CLIENT_ID: { description: 'Google OAuth client ID.', schema: optional },
	GOOGLE_CLIENT_SECRET: { description: 'Google OAuth client secret.', schema: optional },
	OIDC_DISCOVERY_URL: {
		description:
			'OIDC discovery URL, e.g. http://localhost:5556/dex/.well-known/openid-configuration',
		schema: optional
	},
	OIDC_CLIENT_ID: { description: 'OIDC client ID.', schema: optional },
	OIDC_CLIENT_SECRET: { description: 'OIDC client secret.', schema: optional }
});
