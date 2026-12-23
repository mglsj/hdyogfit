// Sets up the limited database login behind the API keys' direct questions and changes
// (src/lib/server/db/claude-login.ts), and saves its address as CLAUDE_DATABASE_URL in the env
// file given, without showing it:
//   bun --env-file=.env.production scripts/claude-login.ts .env.production
// Running it again gives the login a new password; deploy afterwards.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import {
	CLAUDE_LOGIN,
	createClaudeLogin,
	openTablesToClaude
} from '../src/lib/server/db/claude-login';
import { createDatabase } from '../src/lib/server/db/client';
import { useLocalDatabase } from './local-db';

const [file] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || !file) {
	console.error('Usage: bun --env-file=<env file> scripts/claude-login.ts <env file>');
	process.exit(1);
}
const env = readFileSync(file, 'utf8');
// The password must land in the file for the same database it was made in.
if (!env.includes(url)) throw new Error(`${file} is for another database`);

await useLocalDatabase(url);
const database = createDatabase(url);
const password = randomBytes(24).toString('hex');
const claudeUrl = new URL(url);
claudeUrl.username = CLAUDE_LOGIN;
claudeUrl.password = password;
const line = `CLAUDE_DATABASE_URL="${claudeUrl.href}"`;

await createClaudeLogin(database, password);
await openTablesToClaude(database);
writeFileSync(
	file,
	/^CLAUDE_DATABASE_URL=.*$/m.test(env)
		? env.replace(/^CLAUDE_DATABASE_URL=.*$/m, () => line)
		: `${env.trimEnd()}\n${line}\n`
);
console.log(`The login is ready and saved in ${file}.`);
process.exit(0);
