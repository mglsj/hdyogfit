import { logError } from '../error-log';
import { Pool, type PoolClient } from '@neondatabase/serverless';
import { eq } from 'drizzle-orm';
import type { Actor } from '#lib/domain/permissions.ts';
import type { Db } from '../db/client';
import { auditEvent } from '../db/schema';
import { audit } from './audit';
import { authorize, RuleError } from './errors';

const MAX_ROWS = 500;
const MAX_BYTES = 500_000;
const LOOK = /^(select|with|values)\b/i;
const CHANGE = /^(insert|update|delete|with|merge)\b/i;

const withoutComments = (statement: string) =>
	statement.replace(/^(\s+|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/, '');

type Answer = { found: number; lines: string | null; sameNames: boolean | null };

/**
 * Puts a statement inside one that packs its rows into a single answer. Postgres then counts and
 * measures them first, so a huge answer is neither put together nor sent. Only one statement fits in here.
 * A change always reaches all its rows, so those are counted apart; a question stops early.
 */
const packed = (statement: string, kind: 'look' | 'change') => `
	with asked_rows as (
${statement.replace(/;\s*$/, '')}
	), lines as (
		select row_to_json(asked_rows)::text as line from asked_rows limit ${MAX_ROWS + 1}
	), numbered as (
		select line, row_number() over () as n from lines
	)
	select found, case when bytes <= ${MAX_BYTES} then (
		select string_agg(line, ',' order by n) from numbered where n <= ${MAX_ROWS}
	) end as lines, (
		select count(*) > count(distinct name)
		from json_object_keys((select line::json from numbered where n = 1)) name
	) as "sameNames"
	from (
		select ${kind === 'change' ? '(select count(*) from asked_rows)' : 'count(*)'}::int as found,
			sum(octet_length(line)) filter (where n <= ${MAX_ROWS}) as bytes
		from numbered
	) measured`;

/** Reads the packed rows. A number JavaScript would write differently stays as Postgres wrote it. */
function unpack({ found, lines, sameNames }: Answer) {
	if (sameNames) throw new RuleError('sql_same_names');
	if (found > 0 && lines === null) throw new RuleError('sql_too_big');
	const asWritten = (_: string, value: unknown, context?: { source?: string }) =>
		typeof value === 'number' && context?.source && String(value) !== context.source
			? context.source
			: value;
	return {
		rows: JSON.parse(`[${lines ?? ''}]`, asWritten) as Record<string, unknown>[],
		cutShort: found > MAX_ROWS
	};
}

/** Runs `work` as Claude's limited login (db/claude-login.ts), all of it or none of it. */
async function run<T>(
	claudeUrl: string,
	mode: 'read only' | 'read write',
	work: (client: PoolClient) => Promise<T>
) {
	const pool = new Pool({ connectionString: claudeUrl, max: 1 });
	try {
		const client = await pool.connect();
		try {
			await client.query(`begin ${mode}`);
			const result = await work(client);
			await client.query('commit');
			return result;
		} catch (e) {
			await client.query('rollback').catch(() => {});
			throw e;
		} finally {
			client.release(true);
		}
	} finally {
		await pool.end();
	}
}

/** Named, because Postgres takes only one command in a named statement. */
const ask = async (client: PoolClient, text: string) =>
	(await client.query<Answer>({ name: 'packed', text })).rows[0];

/** Answers a question in SQL. Postgres refuses any change here, and every closed table. */
export async function lookUpSql(claudeUrl: string, actor: Actor, statement: string) {
	authorize(actor, 'activity.view');
	if (!LOOK.test(withoutComments(statement))) throw new RuleError('sql_look_only');
	return run(claudeUrl, 'read only', async (client) =>
		unpack(await ask(client, packed(statement, 'look')))
	);
}

/**
 * Changes the data past the app's rules. It is written down as tried before it runs, and as
 * done only once it is saved, so the log never claims a change that didn't happen.
 */
export async function changeSql(
	claudeUrl: string,
	db: Db,
	actor: Actor,
	statement: string,
	reason: string
) {
	authorize(actor, 'activity.view');
	if (!CHANGE.test(withoutComments(statement))) throw new RuleError('sql_change_only');
	if (!reason.trim()) throw new RuleError('reason_required');
	const eventId = await audit(db, actor, {
		action: 'database.try',
		entity: 'database',
		entityId: actor.via?.keyId ?? actor.userId,
		reason: reason.trim(),
		data: { statement }
	});
	const result = await run(claudeUrl, 'read write', async (client) => {
		await client.query('savepoint before');
		try {
			const answer = await ask(client, packed(statement, 'change'));
			return { rowCount: answer.found, ...unpack(answer) };
		} catch (e) {
			if (e instanceof Error && /data-modifying statement must be at the top/.test(e.message))
				throw new RuleError('sql_with_change');
			// Postgres says so before running anything, and it means that no rows come back.
			if (!(e instanceof Error && /does not have a RETURNING clause/.test(e.message))) throw e;
		}
		await client.query('rollback to before');
		const { rowCount } = await client.query({ name: 'plain', text: statement });
		return { rowCount: rowCount ?? 0, rows: [], cutShort: false };
	});
	// It is saved by now: failing here would only make Claude do it twice.
	await db
		.update(auditEvent)
		.set({ action: 'database.change' })
		.where(eq(auditEvent.id, eventId))
		.catch((e: unknown) => logError('a direct change stays logged as tried', e));
	return result;
}
