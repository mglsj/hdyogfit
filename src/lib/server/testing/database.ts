import { sql } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/client';
import { user, userProfile } from '../db/schema';
import { seedLedgerAccounts } from '../services/ledger';
import type { Actor, Role } from '#lib/domain/permissions.ts';

const BASE_DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	'postgres://postgres:postgres@db.localtest.me:4445/hdyogfit_test';

/** How many test files run side by side, each on its own database (vite.config.ts). */
export const TEST_WORKERS = Number(process.env.TEST_WORKERS ?? 6);

/** One worker's database: hdyogfit_test_1, hdyogfit_test_2, … */
export function workerDatabaseUrl(worker: number) {
	const url = new URL(BASE_DATABASE_URL);
	url.pathname += `_${worker}`;
	return url.href;
}

/** The database of the worker running this file (Vitest numbers them from 1). */
export const TEST_DATABASE_URL = workerDatabaseUrl(Number(process.env.VITEST_POOL_ID ?? 1));

/** Logins belong to the whole server, so tests have their own and never touch the real one. */
export const CLAUDE_TEST_LOGIN = 'hdyogfit_claude_test';
export const CLAUDE_TEST_PASSWORD = 'onlyForLocalTests';

/** The same database, through Claude's limited login (db/claude-login.ts). */
export function claudeDatabaseUrl(databaseUrl = TEST_DATABASE_URL) {
	const url = new URL(databaseUrl);
	url.username = CLAUDE_TEST_LOGIN;
	url.password = CLAUDE_TEST_PASSWORD;
	return url.href;
}

export function testDatabase(): Database {
	return createDatabase(TEST_DATABASE_URL);
}

const TABLES = [
	'class_teacher',
	'import_link',
	'import_decision',
	'import_row',
	'import_run',
	'announcement',
	'allocation',
	'payment_leg',
	'payment',
	'expense',
	'expense_reminder',
	'money_movement',
	'journal_line',
	'journal',
	'bill',
	'period_lock',
	'document_sequence',
	'studio_setting',
	'ledger_account',
	'audit_event',
	'attendance_review',
	'attendance_op',
	'renewal_review',
	'charge',
	'attendance',
	'class_session',
	'membership_period',
	'membership_member',
	'membership',
	'calendar_exception',
	'batch_schedule',
	'package_price',
	'package',
	'member_private_note',
	'member_guardian',
	'member_grant',
	'invitation_member',
	'invitation',
	'member',
	'family',
	'batch',
	'user_profile',
	'apikey',
	'verification',
	'session',
	'account',
	'"user"'
];

/** Empties every table so each test starts from nothing. */
export async function resetDatabase(database: Database) {
	await database.db.execute(sql.raw(`truncate ${TABLES.join(', ')} restart identity cascade`));
	await seedLedgerAccounts(database.db);
}

let counter = 0;

/** Creates a signed-up user with a profile and returns their Actor. */
export async function createUserWithRole(
	database: Database,
	role: Role,
	name = `${role} ${++counter}`
): Promise<Actor> {
	const [created] = await database.db
		.insert(user)
		.values({ name, email: `${role}${++counter}@example.test`, emailVerified: true })
		.returning({ id: user.id });
	await database.db.insert(userProfile).values({ userId: created.id, role, displayName: name });
	return { role, userId: created.id, batchIds: [], memberIds: [] };
}
