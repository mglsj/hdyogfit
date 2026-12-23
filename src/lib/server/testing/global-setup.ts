import { useLocalDatabase } from '../../../../scripts/local-db';
import { prepareTestDatabase } from '../../../../scripts/test-databases';
import { createClaudeLogin, openTablesToClaude } from '../db/claude-login';
import { createDatabase } from '../db/client';
import {
	CLAUDE_TEST_LOGIN,
	CLAUDE_TEST_PASSWORD,
	TEST_WORKERS,
	workerDatabaseUrl
} from './database';

/** Integration tests run against real PostgreSQL: `docker compose up -d` first. */
export default async function setup() {
	await useLocalDatabase(workerDatabaseUrl(1));
	const urls = Array.from({ length: TEST_WORKERS }, (_, i) => workerDatabaseUrl(i + 1));
	await Promise.all(urls.map(prepareTestDatabase));
	// One login for the whole server, opened in each database.
	await createClaudeLogin(createDatabase(urls[0]), CLAUDE_TEST_PASSWORD, CLAUDE_TEST_LOGIN);
	await Promise.all(urls.map((url) => openTablesToClaude(createDatabase(url), CLAUDE_TEST_LOGIN)));
}
