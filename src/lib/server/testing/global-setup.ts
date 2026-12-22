import { useLocalDatabase } from '../../../../scripts/local-db';
import { prepareTestDatabase } from '../../../../scripts/test-databases';
import { TEST_WORKERS, workerDatabaseUrl } from './database';

/** Integration tests run against real PostgreSQL: `docker compose up -d` first. */
export default async function setup() {
	await useLocalDatabase(workerDatabaseUrl(1));
	await Promise.all(
		Array.from({ length: TEST_WORKERS }, (_, i) => prepareTestDatabase(workerDatabaseUrl(i + 1)))
	);
}
