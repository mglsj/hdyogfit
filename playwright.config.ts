import { generateKeyPairSync } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

/** How many tests run side by side, each with its own server and database. 1 = one at a time. */
export const E2E_WORKERS = Number(process.env.E2E_WORKERS ?? 4);

const BASE_DATABASE_URL =
	process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@db.localtest.me:4446/hdyogfit_e2e';

/** One worker's database: hdyogfit_e2e_1, hdyogfit_e2e_2, … */
export function workerDatabaseUrl(worker: number) {
	const url = new URL(BASE_DATABASE_URL);
	url.pathname += `_${worker}`;
	return url.href;
}

/** One worker's server; its sign-in page is 10000 ports up. */
export const workerPort = (worker: number) => 4180 + worker;

/** Answers once every worker's server does (scripts/e2e-servers.ts). */
export const READY_PORT = 4180;

// Playwright reads this file again inside each worker, with its number (from 0) set.
const worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0) + 1;
export const E2E_DATABASE_URL = workerDatabaseUrl(worker);

/** E2E runs the production build against its own databases and the local sign-in page. */
export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.ts',
	globalSetup: './e2e/global-setup.ts',
	workers: E2E_WORKERS,
	fullyParallel: true,
	timeout: 120_000,
	// Several servers share the machine, so pages can take a little longer to answer.
	expect: { timeout: 15_000 },
	use: { baseURL: `http://localhost:${workerPort(worker)}`, trace: 'retain-on-failure' },
	webServer: {
		command: 'bun scripts/e2e-servers.ts',
		port: READY_PORT,
		timeout: 300_000,
		reuseExistingServer: false,
		env: {
			BACKUP_PUBLIC_KEY: JSON.stringify(
				generateKeyPairSync('rsa', { modulusLength: 4096 }).publicKey.export({ format: 'jwk' })
			),
			AUTH_PROVIDER: 'local'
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
