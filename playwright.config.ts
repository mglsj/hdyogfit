import { generateKeyPairSync } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

/** E2E runs the production build against its own database and the local Dex sign-in. */
export const E2E_DATABASE_URL =
	process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@db.localtest.me:5432/hdyogfit_e2e';

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.ts',
	globalSetup: './e2e/global-setup.ts',
	// One database and one identity provider: run journeys one at a time.
	workers: 1,
	fullyParallel: false,
	timeout: 60_000,
	use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
	webServer: {
		command: 'bun run build && bun run preview',
		port: 4173,
		timeout: 300_000,
		reuseExistingServer: false,
		env: {
			DATABASE_URL: E2E_DATABASE_URL,
			BACKUP_PUBLIC_KEY: JSON.stringify(
				generateKeyPairSync('rsa', { modulusLength: 4096 }).publicKey.export({ format: 'jwk' })
			),
			ORIGIN: 'http://localhost:4173',
			AUTH_PROVIDER: 'oidc',
			OIDC_DISCOVERY_URL: 'http://localhost:5556/dex/.well-known/openid-configuration',
			OIDC_CLIENT_ID: 'hdyogfit-dev',
			OIDC_CLIENT_SECRET: 'hdyogfit-dev-secret'
		}
	},
	projects: [
		{ name: 'phone', use: { ...devices['Pixel 7'] } },
		{
			name: 'tablet',
			use: {
				viewport: { width: 800, height: 1280 },
				isMobile: true,
				hasTouch: true,
				deviceScaleFactor: 2
			}
		}
	]
});
