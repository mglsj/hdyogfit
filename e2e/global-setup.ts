import { sql } from 'drizzle-orm';
import { prepareTestDatabase } from '../scripts/test-databases';
import { createDatabase } from '../src/lib/server/db/client';
import { E2E_WORKERS, workerDatabaseUrl } from '../playwright.config';
import { seedStudio } from './fixtures';

/** Fresh databases for every run: schema, studio setup and synthetic people. */
export default async function setup() {
	await Promise.all(Array.from({ length: E2E_WORKERS }, (_, i) => prepare(i + 1)));
}

async function prepare(worker: number) {
	const url = workerDatabaseUrl(worker);
	await prepareTestDatabase(url);
	const database = createDatabase(url);
	const { rows } = await database.db.execute<{ tablename: string }>(
		sql`select tablename from pg_tables where schemaname = 'public'`
	);
	const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
	await database.db.execute(sql.raw(`truncate ${tables} restart identity cascade`));
	await seedStudio(database);
}
