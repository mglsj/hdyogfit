// Makes an owner a superadmin, or an ordinary owner again. Only possible from this computer:
//   bun scripts/superadmin.ts --add you@gmail.com
//   bun scripts/superadmin.ts --remove you@gmail.com     refused for the last one
// Uses DATABASE_URL from .env; for the live app, bun --env-file=.env.production. They must have
// signed in once. Every step is safe to run twice.
import { createDatabase } from '../src/lib/server/db/client';
import { setSuperadmin } from '../src/lib/server/services/access';
import { RuleError } from '../src/lib/server/services/errors';
import { useLocalDatabase } from './local-db';

const [flag, email] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if ((flag !== '--add' && flag !== '--remove') || !email) {
	console.error('Usage: bun scripts/superadmin.ts --add|--remove email');
	process.exit(1);
}
const refusals: Record<string, string> = {
	not_found: 'Nobody with that email has signed in yet.',
	owner_required: 'Only an owner whose access is on can be a superadmin.',
	last_superadmin: 'They are the only superadmin. Add another one first.'
};
await useLocalDatabase(url);
try {
	await setSuperadmin(createDatabase(url), email, flag === '--add');
	console.log(flag === '--add' ? 'They are a superadmin.' : 'They are an ordinary owner.');
	process.exit(0);
} catch (e) {
	if (!(e instanceof RuleError)) throw e;
	console.error(refusals[e.code] ?? e.code);
	process.exit(1);
}
