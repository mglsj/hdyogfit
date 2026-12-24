import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { useLocalDatabase } from './scripts/local-db.ts';
import { serveLocalSignIn } from './scripts/local-sign-in.ts';

/**
 * `bun run dev` and `bun run preview` reach the Docker database and offer its people to sign in
 * as, without another terminal.
 */
const localServices: Plugin = {
	name: 'local-services',
	configureServer: ({ config }) => startLocalServices(config.mode),
	configurePreviewServer: ({ config }) => startLocalServices(config.mode)
};
async function startLocalServices(mode: string) {
	// Tests look after their own databases.
	if (process.env.VITEST) return;
	const { DATABASE_URL, ORIGIN, AUTH_PROVIDER } = loadEnv(mode, '.', '');
	await useLocalDatabase(DATABASE_URL);
	if (AUTH_PROVIDER === 'local') await serveLocalSignIn(DATABASE_URL, ORIGIN);
}

export default defineConfig({
	plugins: [
		localServices,
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
				experimental: { async: true }
			},
			adapter: adapter(),
			// Only the app's own scripts run, and no other site can show the app inside its page.
			csp: {
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// Svelte's transitions and the drawers set styles as they move.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'frame-ancestors': ['none']
				}
			},
			experimental: { remoteFunctions: true }
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
			emitTsDeclarations: true
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.int.{test,spec}.{js,ts}']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'integration',
					environment: 'node',
					include: ['src/**/*.int.{test,spec}.{js,ts}'],
					globalSetup: ['src/lib/server/testing/global-setup.ts'],
					// Each worker has its own database (src/lib/server/testing/database.ts).
					maxWorkers: Number(process.env.TEST_WORKERS ?? 6),
					// Starts once the others are done: groups with different worker limits can't overlap.
					sequence: { groupOrder: 1 },
					testTimeout: 30000,
					hookTimeout: 60000
				}
			}
		]
	}
});
