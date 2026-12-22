import { spawn } from 'node:child_process';
import type { Socket } from 'node:net';

/** Where the proxy for a local database listens; null for a real Neon database. */
function proxyPort(url: string) {
	const { hostname, port } = new URL(url);
	if (hostname !== 'db.localtest.me') return null;
	// The same rule as src/lib/server/db/client.ts: 5432 stands for the usual proxy.
	return !port || port === '5432' ? 4444 : Number(port);
}

/** Where that proxy answers; null for a real Neon database. */
export function localProxyUrl(url: string) {
	const port = proxyPort(url);
	return port && `http://127.0.0.1:${port}`;
}

/** Kept on the process itself: `bun run dev` loads this file again whenever it restarts. */
const started = ((globalThis as { localDatabasePorts?: Set<number> }).localDatabasePorts ??=
	new Set());

/**
 * Makes sure a local database can be reached for as long as this process runs. Every process
 * starts its own scripts/local-db-proxy.ts; the first on a port answers for all of them, and
 * when it ends with its process, another takes over. Does nothing for a database that isn't
 * local.
 */
export async function useLocalDatabase(url: string | undefined) {
	const port = url ? proxyPort(url) : null;
	if (!port || started.has(port)) return;
	started.add(port);
	const answers = () =>
		fetch(`http://127.0.0.1:${port}/`).then(
			() => true,
			() => false
		);
	const proxy = spawn('bun', ['scripts/local-db-proxy.ts', String(port)], {
		stdio: ['pipe', 'ignore', 'inherit']
	});
	// Neither keeps this process running; when it ends, the pipe closes and so does the proxy.
	proxy.unref();
	(proxy.stdin as Socket).unref?.();
	for (let tries = 0; !(await answers()); tries++) {
		if (tries === 100) throw new Error(`The local database proxy did not start on port ${port}`);
		await new Promise((done) => setTimeout(done, 100));
	}
}
