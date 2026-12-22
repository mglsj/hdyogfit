import { neon, neonConfig, Pool } from '@neondatabase/serverless';
import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { drizzle as drizzlePool } from 'drizzle-orm/neon-serverless';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

/** Anything that can run queries: the HTTP client or an open transaction. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export type Database = {
	/** Stateless HTTP client for single statements. */
	db: Db;
	/** Runs `fn` inside one interactive transaction; any throw rolls everything back. */
	transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
};

const LOCAL_HOSTS = /(^|\.)localtest\.me$|^localhost$|^127\.0\.0\.1$/;

/** Points the Neon driver at the local proxy (scripts/local-db.ts) when the URL is local. */
function configureForHost(url: string) {
	const { hostname: host, port } = new URL(url);
	if (!LOCAL_HOSTS.test(host)) return;
	const proxyHost = (h: string) => (h === 'db.localtest.me' ? '127.0.0.1' : h);
	// 5432 stands for the usual proxy; tests name their own, so neither disturbs the other.
	const proxyPort = !port || port === '5432' ? '4444' : port;
	neonConfig.fetchEndpoint = (h) => `http://${proxyHost(h)}:${proxyPort}/sql`;
	neonConfig.wsProxy = (h) => `${proxyHost(h)}:${proxyPort}/v1`;
	neonConfig.useSecureWebSocket = false;
	neonConfig.pipelineTLS = false;
	neonConfig.pipelineConnect = false;
}

export function createDatabase(url: string): Database {
	configureForHost(url);
	const db = drizzleHttp(neon(url), { schema }) as unknown as Db;

	return {
		db,
		async transaction(fn) {
			// A pool must not outlive the request on Cloudflare Workers, so each
			// transaction opens and closes its own WebSocket connection.
			const pool = new Pool({ connectionString: url });
			try {
				const pooled = drizzlePool(pool, { schema });
				return await pooled.transaction((tx) => fn(tx));
			} finally {
				await pool.end();
			}
		}
	};
}
