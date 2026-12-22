// Speaks the Neon driver's HTTP and WebSocket protocols in front of the local Docker Postgres,
// so the app runs the same database code here as on Cloudflare. Started when needed by
// scripts/local-db.ts, with the port to listen on. Local use only.
import { connect, type Socket } from 'node:net';
import { neonConfig, Pool } from '@neondatabase/serverless';

const PORT = Number(process.argv[2] ?? 4444);
const POSTGRES = { host: '127.0.0.1', port: 5433, noDelay: true };

type Query = { query: string; params: unknown[] };
type Client = { query: Pool['query'] };

neonConfig.wsProxy = () => `127.0.0.1:${PORT}/v1`;
neonConfig.useSecureWebSocket = false;
neonConfig.pipelineTLS = false;
neonConfig.pipelineConnect = false;

const pools = new Map<string, Pool>();
function poolFor(url: string) {
	let pool = pools.get(url);
	if (!pool) {
		pool = new Pool({ connectionString: url, max: 10 });
		// Postgres may restart, or a test drop its database, while a connection is idle.
		pool.on('error', () => {});
		pools.set(url, pool);
	}
	return pool;
}

/** Values stay as Postgres wrote them: the driver at the other end reads them. */
const raw = { getTypeParser: () => (value: string) => value };

async function run(client: Client, { query, params }: Query) {
	const result = await client.query({
		text: query,
		values: params,
		rowMode: 'array',
		types: raw
	} as never);
	const { command, rowCount, rows, fields } = result as unknown as Record<string, unknown>;
	return { command, rowCount, rows, fields, rowAsArray: true };
}

async function answer(request: Request) {
	const pool = poolFor(request.headers.get('Neon-Connection-String')!);
	const body = (await request.json()) as Query | { queries: Query[] };
	if (!('queries' in body)) return run(pool, body);
	const client = await pool.connect();
	try {
		await client.query('begin');
		const results = [];
		for (const query of body.queries) results.push(await run(client, query));
		await client.query('commit');
		return { results };
	} catch (error) {
		await client.query('rollback');
		throw error;
	} finally {
		client.release();
	}
}

// Whoever started this has ended.
process.stdin.on('end', () => process.exit()).resume();

const listen = () =>
	Bun.serve<{ postgres?: Socket }>({
		hostname: '127.0.0.1',
		port: PORT,
		async fetch(request, server) {
			const { pathname } = new URL(request.url);
			if (pathname === '/v1') {
				return server.upgrade(request, { data: {} })
					? undefined
					: new Response('WebSocket expected', { status: 426 });
			}
			if (pathname !== '/sql') return new Response('ready');
			try {
				return Response.json(await answer(request));
			} catch (error) {
				return Response.json(
					{ ...(error as object), message: (error as Error).message },
					{ status: 400 }
				);
			}
		},
		websocket: {
			open(ws) {
				const postgres = connect(POSTGRES);
				postgres.on('data', (data) => void ws.sendBinary(data));
				postgres.on('close', () => ws.close());
				postgres.on('error', () => ws.close());
				ws.data.postgres = postgres;
			},
			message: (ws, message) => void ws.data.postgres?.write(message),
			close: (ws) => void ws.data.postgres?.end()
		}
	});

// Another process's proxy may be answering on this port; take over when it ends.
for (;;) {
	try {
		listen();
		break;
	} catch (error) {
		if ((error as { code?: string }).code !== 'EADDRINUSE') throw error;
		await Bun.sleep(50);
	}
}
