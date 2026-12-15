import { runMigrations } from '../../../../scripts/migrate';
import { TEST_DATABASE_URL } from './database';

/** Integration tests run against real PostgreSQL: `docker compose up -d` first. */
export default async function setup() {
	await runMigrations(TEST_DATABASE_URL);
}
