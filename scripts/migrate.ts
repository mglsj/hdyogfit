// Applies drizzle/ migrations to DATABASE_URL (or the URL given as the first argument).
import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { migrate } from 'drizzle-orm/neon-serverless/migrator';
import { isOpenToClaude, openTablesToClaude } from '../src/lib/server/db/claude-login';
import { createDatabase } from '../src/lib/server/db/client';
import { useLocalDatabase } from './local-db';

export async function runMigrations(url: string) {
	const database = createDatabase(url); // applies local-proxy settings for localtest.me URLs
	const pool = new Pool({ connectionString: url });
	try {
		await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
		// Where scripts/claude-login.ts opened this database, keep that in step with the tables.
		if (await isOpenToClaude(database)) await openTablesToClaude(database);
	} finally {
		await pool.end();
	}
}

if (import.meta.main) {
	const url = process.argv[2] ?? process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	await useLocalDatabase(url);
	await runMigrations(url);
	console.log('Migrations applied');
}
