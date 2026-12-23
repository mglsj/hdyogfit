// Builds the app once and serves it to every e2e worker, each with its own port, database and
// folder (two preview servers can't share one). Started by playwright.config.ts.
// All of it happens in a temporary folder: a build here would replace the generated files a
// running `bun run dev` is using.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { useLocalDatabase } from './local-db';
import { E2E_WORKERS, READY_PORT, workerDatabaseUrl, workerPort } from '../playwright.config';

const ROOT = join(tmpdir(), 'hdyogfit-e2e');
/** Everything the build reads, and `vite preview` after it. */
const SOURCES = [
	'src',
	'static',
	'messages',
	'project.inlang',
	'scripts',
	'drizzle',
	'package.json',
	'tsconfig.json',
	'cloudflare.config.ts',
	'vite.config.ts'
];
const BUILT = ['.svelte-kit', '.cloudflare'];

await useLocalDatabase(workerDatabaseUrl(1));

// Remove the link itself first, so clearing the folder can never reach the real packages.
const packages = join(ROOT, 'node_modules');
if (existsSync(packages)) unlinkSync(packages);
rmSync(ROOT, { recursive: true, force: true });
const source = join(ROOT, 'build');
mkdirSync(source, { recursive: true });
symlinkSync(resolve('node_modules'), packages, 'junction');
copy('.', source, SOURCES);
const build = spawnSync('bun', ['run', 'build'], { cwd: source, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

function copy(from: string, to: string, paths: string[]) {
	for (const path of paths) cpSync(join(from, path), join(to, path), { recursive: true });
}

let ready = false;
const workers = Array.from({ length: E2E_WORKERS }, (_, i) => i + 1);
for (const worker of workers) {
	const cwd = join(ROOT, String(worker));
	copy(source, cwd, [...SOURCES, ...BUILT]);
	const port = String(workerPort(worker));
	const server = spawn('bun', ['x', 'vite', 'preview', '--port', port, '--strictPort'], {
		cwd,
		stdio: ['ignore', 'ignore', 'inherit'],
		env: {
			...process.env,
			DATABASE_URL: workerDatabaseUrl(worker),
			// Never the one in .env: that is this computer's own data.
			CLAUDE_DATABASE_URL: '',
			ORIGIN: `http://localhost:${port}`
		}
	});
	server.on('exit', (code) => {
		// Once testing has begun, this is Playwright stopping everything at the end.
		if (ready) return;
		console.error(`The server on port ${port} stopped (${code})`);
		process.exit(1);
	});
	// One at a time: servers starting together can pick the same internal port.
	while (!(await answers(port))) await new Promise((done) => setTimeout(done, 250));
}
ready = true;
createServer((_, response) => response.end('ready')).listen(READY_PORT);

/** Whether the server is up; the databases may not be set up yet, so any answer will do. */
async function answers(port: string) {
	return fetch(`http://localhost:${port}/manifest.webmanifest`).then(
		() => true,
		() => false
	);
}
