import { sql } from 'drizzle-orm';
import { runMigrations } from '../scripts/migrate';
import { createDatabase } from '../src/lib/server/db/client';
import { E2E_DATABASE_URL } from '../playwright.config';
import { seedStudio } from './fixtures';

/** Fresh database for every run: schema, studio setup and synthetic people. */
export default async function setup() {
	await runMigrations(E2E_DATABASE_URL);
	const database = createDatabase(E2E_DATABASE_URL);
	const { rows } = await database.db.execute<{ tablename: string }>(
		sql`select tablename from pg_tables where schemaname = 'public'`
	);
	const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
	await database.db.execute(sql.raw(`truncate ${tables} restart identity cascade`));
	await seedStudio(database);
}
