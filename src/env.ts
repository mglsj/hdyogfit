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
	CLAUDE_DATABASE_URL: {
		description:
			'The same database through Claude’s limited login (scripts/claude-login.ts). Without it, API keys can’t ask or change anything in SQL.',
		schema: optional
	},
	ORIGIN: {
		description: 'The app origin (base URL), e.g. `http://localhost:5173`.'
	},
	BETTER_AUTH_SECRET: {
		description: 'Secret used to sign sessions. At least 32 random characters.'
	},
	AUTH_PROVIDER: {
		description:
			'`google` in production. `local` to sign in as anyone in the local database (scripts/local-sign-in.ts).',
		schema: v.optional(v.picklist(['google', 'local']), 'google')
	},
	GOOGLE_CLIENT_ID: { description: 'Google OAuth client ID.', schema: optional },
	GOOGLE_CLIENT_SECRET: { description: 'Google OAuth client secret.', schema: optional }
});
