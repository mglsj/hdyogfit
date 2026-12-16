import { defineConfig, bindings } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'hdyogfit',
		compatibilityDate: '2026-12-15',
		// Paraglide and Better Auth use AsyncLocalStorage on the server.
		compatibilityFlags: ['nodejs_compat'],
		env: {
			BACKUP_PUBLIC_KEY: bindings.secret(),
			ORIGIN: bindings.secret(),
			DATABASE_URL: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			AUTH_PROVIDER: bindings.secret(),
			GOOGLE_CLIENT_ID: bindings.secret(),
			GOOGLE_CLIENT_SECRET: bindings.secret(),
			OIDC_DISCOVERY_URL: bindings.secret(),
			OIDC_CLIENT_ID: bindings.secret(),
			OIDC_CLIENT_SECRET: bindings.secret()
		}
	}
});
