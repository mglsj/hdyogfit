// Used only by `bun run auth:schema` to generate src/lib/server/db/auth.schema.ts.
// The real configuration lives in src/lib/server/auth.ts.
import { apiKey } from '@better-auth/api-key';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { localSignInPlugin } from '../src/lib/server/auth-options';

export const auth = betterAuth({
	database: drizzleAdapter({} as never, { provider: 'pg' }),
	advanced: { database: { generateId: 'uuid' } },
	plugins: [
		localSignInPlugin({ AUTH_PROVIDER: 'local', ORIGIN: 'http://localhost:5173' }),
		apiKey()
	]
});
