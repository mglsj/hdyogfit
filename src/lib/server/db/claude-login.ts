import { sql } from 'drizzle-orm';
import type { Database } from './client';

/**
 * The database login behind Claude's direct questions and changes. It isn't the app's own login:
 * whatever is asked, Postgres itself refuses everything not opened here. A new table stays
 * closed until it is added to one of these lists (claude-login.int.spec.ts checks they are full).
 */
export const CLAUDE_LOGIN = 'hdyogfit_claude';

export const TABLE_ACCESS = {
	change: [
		'allocation',
		'announcement',
		'attendance',
		'attendance_review',
		'batch_schedule',
		'bill',
		'calendar_exception',
		'charge',
		'class_session',
		'document_sequence',
		'expense',
		'expense_reminder',
		'journal',
		'journal_line',
		'ledger_account',
		'membership',
		'membership_member',
		'membership_period',
		'money_movement',
		'notification_seen',
		'package',
		'package_price',
		'payment',
		'payment_leg',
		'period_lock',
		'renewal_review',
		'studio_setting'
	],
	/** To change in part: see LIMITED_WRITES. */
	limited: ['batch', 'class_teacher', 'family', 'member', 'member_guardian'],
	/** Who has which role, and what was done: to look at, never to rewrite. */
	view: ['attendance_op', 'audit_event', 'user_profile'],
	/** Logins, who may sign in, keys, health notes, and the raw Excel rows that may hold any of it. */
	closed: [
		'account',
		'apikey',
		'import_decision',
		'import_link',
		'import_row',
		'import_run',
		'invitation',
		'invitation_member',
		'member_grant',
		'member_private_note',
		'session',
		'user',
		'verification'
	]
} as const;

/** Of these, only some columns: the log's data can hold the email someone was invited with,
 * and `via` the name of another key. */
export const COLUMN_ACCESS: Record<string, readonly string[]> = {
	audit_event: [
		'id',
		'actor_user_id',
		'action',
		'entity',
		'entity_id',
		'reason',
		'via_key_id',
		'created_at'
	]
};

const CONTACT = ['name', 'phone', 'relation', 'position'];
const DETAILS = [
	'full_name',
	'phone',
	'joining_date',
	'date_of_birth',
	'gender',
	'address',
	'status'
];
const BATCH = ['name', 'capacity', 'eligibility', 'active_from', 'active_until', 'sort'];

/**
 * The columns that can be written here. The rest decide who can sign in and whom they see: saved
 * emails, whose guardian someone is, Kids or Adults, a batch's teacher or stand-in,
 * someone's usual batch, whose teacher sees their record, and their family, whose fees they see. Rows are never deleted, as that takes health notes and access along with them.
 */
export const LIMITED_WRITES: Record<
	(typeof TABLE_ACCESS.limited)[number],
	{ insert: readonly string[]; update: readonly string[] }
> = {
	batch: { insert: BATCH, update: BATCH },
	class_teacher: {
		insert: ['batch_id', 'date', 'teacher_user_id', 'status'],
		update: ['status']
	},
	family: { insert: ['name'], update: ['name'] },
	member: { insert: [...DETAILS, 'category', 'default_batch_id', 'family_id'], update: DETAILS },
	member_guardian: { insert: [...CONTACT, 'member_id'], update: CONTACT }
};

/**
 * The address for direct questions and changes, or none: only when it is this login, on the very
 * database the app uses. After a move to another database the old address must not go on working.
 */
export function claudeAddress(appUrl: string, claudeUrl?: string, login = CLAUDE_LOGIN) {
	if (!claudeUrl || !URL.canParse(claudeUrl)) return undefined;
	const [app, claude] = [new URL(appUrl), new URL(claudeUrl)];
	const same = app.host === claude.host && app.pathname === claude.pathname;
	if (same && claude.username === login) return claudeUrl;
	console.error(
		'CLAUDE_DATABASE_URL is for another database or login: run scripts/claude-login.ts'
	);
	return undefined;
}

const names = (tables: readonly string[]) =>
	sql.raw(tables.map((table) => `public."${table}"`).join(', '));

/** Makes the login, or gives it a new password. The password must be letters and digits. */
export async function createClaudeLogin({ db }: Database, password: string, login = CLAUDE_LOGIN) {
	if (!/^\w{12,}$/.test(password))
		throw new Error('The password must be 12 or more letters or digits');
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
	const { rows } = (await db.execute(
		sql`select 1 from pg_roles where rolname = ${login}`
	)) as unknown as { rows: unknown[] };
	try {
		await db.execute(
			sql.raw(`${rows.length ? 'alter' : 'create'} role ${login} login password '${password}'`)
		);
	} catch (e) {
		// The error quotes the whole statement: pass on only what Postgres said about it.
		const cause =
			e instanceof Error && e.cause instanceof Error ? e.cause.message : 'unknown error';
		// eslint-disable-next-line preserve-caught-error -- the original holds the password
		throw new Error(`The login was not saved: ${cause.replaceAll(password, '…')}`);
	}
	await db.execute(sql.raw(`alter role ${login} set statement_timeout = '10s'`));
}

/** Whether the login was let into this very database: it exists for the whole server. */
export async function isOpenToClaude({ db }: Database, login = CLAUDE_LOGIN) {
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
	const { rows } = (await db.execute(sql`
		select 1 from pg_class c
		cross join lateral aclexplode(c.relacl) given
		join pg_roles r on r.oid = given.grantee
		where c.relnamespace = 'public'::regnamespace and r.rolname = ${login}
		limit 1
	`)) as unknown as { rows: unknown[] };
	return rows.length > 0;
}

/** Opens this database's tables to the login as listed above, and closes everything else. */
export async function openTablesToClaude(database: Database, login = CLAUDE_LOGIN) {
	const role = sql.raw(login);
	await database.transaction(async (tx) => {
		await tx.execute(sql`revoke all on all tables in schema public from ${role}`);
		// Taking back a whole table leaves nothing of its columns open either.
		await tx.execute(sql`grant usage on schema public to ${role}`);
		await tx.execute(
			sql`grant select, insert, update, delete on ${names(TABLE_ACCESS.change)} to ${role}`
		);
		await tx.execute(sql`grant select on ${names(TABLE_ACCESS.limited)} to ${role}`);
		for (const table of TABLE_ACCESS.limited) {
			const { insert, update } = LIMITED_WRITES[table];
			const columns = sql.raw(`insert (${insert.join(', ')}), update (${update.join(', ')})`);
			await tx.execute(sql`grant ${columns} on ${names([table])} to ${role}`);
		}
		for (const table of TABLE_ACCESS.view) {
			const columns = COLUMN_ACCESS[table];
			const only = sql.raw(columns ? `(${columns.join(', ')})` : '');
			await tx.execute(sql`grant select ${only} on ${names([table])} to ${role}`);
		}
	});
}
