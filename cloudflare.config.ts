import { defineConfig, bindings } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'hdyogfit',
		compatibilityDate: '2026-12-15',
		// Paraglide and Better Auth use AsyncLocalStorage on the server.
		compatibilityFlags: ['nodejs_compat'],
		// Every page asks the database several questions: run next to it (Neon, Singapore).
		placement: { region: 'aws:ap-southeast-1' },
		// Keeps what error-log.ts writes, for looking into "Something went wrong". Addresses are kept
		// without their query, and requests that worked aren't kept at all.
		observability: {
			enabled: true,
			redactQueryString: true,
			logs: { enabled: true, invocationLogs: false },
			traces: { enabled: false }
		},
		env: {
			BACKUP_PUBLIC_KEY: bindings.secret(),
			ORIGIN: bindings.secret(),
			DATABASE_URL: bindings.secret(),
			CLAUDE_DATABASE_URL: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			AUTH_PROVIDER: bindings.secret(),
			GOOGLE_CLIENT_ID: bindings.secret(),
			GOOGLE_CLIENT_SECRET: bindings.secret()
		}
	}
});
