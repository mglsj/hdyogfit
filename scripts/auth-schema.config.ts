// Used only by `bun run auth:schema` to generate src/lib/server/db/auth.schema.ts.
// The real configuration lives in src/lib/server/auth.ts.
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { oidcPlugin } from '../src/lib/server/auth-options';

export const auth = betterAuth({
	database: drizzleAdapter({} as never, { provider: 'pg' }),
	advanced: { database: { generateId: 'uuid' } },
	plugins: [oidcPlugin({ AUTH_PROVIDER: 'oidc' })]
});
