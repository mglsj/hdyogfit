import { Pool } from '@neondatabase/serverless';
import { createDatabase } from '../src/lib/server/db/client';
import { useLocalDatabase } from './local-db';
import { runMigrations } from './migrate';

/** Creates a local test database if it isn't there yet, and brings its tables up to date. */
export async function prepareTestDatabase(url: string) {
	await useLocalDatabase(url);
	createDatabase(url); // applies local-proxy settings for localtest.me URLs
	const name = new URL(url).pathname.slice(1);
	if (!/^\w+$/.test(name)) throw new Error(`Not a test database name: ${name}`);
	const server = new URL(url);
	server.pathname = '/postgres';
	const admin = new Pool({ connectionString: server.href });
	try {
		const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [name]);
		if (!rowCount) await admin.query(`create database ${name}`);
	} finally {
		await admin.end();
	}
	await runMigrations(url);
}
