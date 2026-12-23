import { inspect } from 'node:util';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '#lib/domain/permissions.ts';
import { changeSql, lookUpSql } from '../services/direct-sql';
import {
	CLAUDE_TEST_LOGIN,
	claudeDatabaseUrl,
	createUserWithRole,
	resetDatabase,
	testDatabase
} from '../testing/database';
import {
	claudeAddress,
	createClaudeLogin,
	isOpenToClaude,
	LIMITED_WRITES,
	TABLE_ACCESS
} from './claude-login';
import { auditEvent, family, member, memberPrivateNote } from './schema';

const database = testDatabase();
const { db } = database;
const url = claudeDatabaseUrl();
let claude: Actor;

const look = (statement: string) => lookUpSql(url, claude, statement);
const change = (statement: string) => changeSql(url, db, claude, statement, 'Test');

beforeEach(async () => {
	await resetDatabase(database);
	claude = {
		...(await createUserWithRole(database, 'owner')),
		superadmin: true,
		via: { keyId: 'k-1', name: 'Laptop' }
	};
	const [person] = await db
		.insert(member)
		.values({ fullName: 'Asha Test', joiningDate: '2026-04-01', category: 'senior' })
		.returning();
	await db.insert(memberPrivateNote).values({ memberId: person.id, note: 'Bad knee' });
	await db.insert(family).values({ name: 'Test family' });
});

describe('Claude’s database login', () => {
	it('has a decision for every table', async () => {
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
		const { rows } = (await db.execute(
			sql`select tablename from pg_tables where schemaname = 'public' order by 1`
		)) as unknown as { rows: { tablename: string }[] };
		expect(Object.values(TABLE_ACCESS).flat().sort()).toEqual(rows.map((r) => r.tablename).sort());
	});

	it('is used only on the app’s own database, and only as itself', () => {
		const app = 'postgres://app:secret@db.example.com/studio?sslmode=require';
		const claude = 'postgres://hdyogfit_claude:other@db.example.com/studio?sslmode=require';
		expect(claudeAddress(app, claude)).toBe(claude);
		expect(claudeAddress(app)).toBeUndefined();
		expect(claudeAddress(app, app)).toBeUndefined();
		expect(claudeAddress(app, claude.replace('db.', 'old.'))).toBeUndefined();
		expect(claudeAddress(app, claude.replace('/studio', '/before'))).toBeUndefined();
	});

	it('never repeats the password when it can’t be saved', async () => {
		const password = 'verySecretPassword';
		// Postgres keeps names starting with pg_ to itself, so this one is refused.
		const failed = await createClaudeLogin(database, password, 'pg_test_claude').then(
			() => null,
			(e: Error) => e
		);
		expect(failed?.message).toMatch(/not saved: .*reserved/);
		expect(inspect(failed, { depth: 9 })).not.toContain(password);
	});

	it('counts as let in only where its tables were opened', async () => {
		expect(await isOpenToClaude(database, CLAUDE_TEST_LOGIN)).toBe(true);
		// A login every server has, and that nobody let into this database.
		expect(await isOpenToClaude(database, 'pg_monitor')).toBe(false);
	});

	it('answers questions, with dates as they are written', async () => {
		expect(await look('select full_name, joining_date from member;')).toEqual({
			rows: [{ full_name: 'Asha Test', joining_date: '2026-04-01' }],
			cutShort: false
		});
		const many = await look('select n from generate_series(1, 600) n order by n desc');
		expect(many).toMatchObject({ cutShort: true });
		expect(many.rows).toHaveLength(500);
		expect(many.rows[0]).toEqual({ n: 600 });
		// Numbers JavaScript would round stay as they are written.
		expect((await look('select 9007199254740993 as big, 10.50 as exact, 7 as n')).rows).toEqual([
			{ big: '9007199254740993', exact: '10.50', n: 7 }
		]);
		expect(await look('select 1 where false -- nothing')).toEqual({ rows: [], cutShort: false });
	});

	it('refuses an answer too big to hold, and then changes nothing', async () => {
		await expect(look(`select repeat('x', 5000000) as x`)).rejects.toThrow('sql_too_big');
		await expect(
			change(`update family set name = 'X' returning repeat('x', 5000000)`)
		).rejects.toThrow('sql_too_big');
		expect((await look('select name from family')).rows).toEqual([{ name: 'Test family' }]);
	});

	it('refuses columns with the same name, as only one would be seen', async () => {
		await expect(
			look('select m.full_name, f.* , f.name from member m cross join family f')
		).rejects.toThrow('sql_same_names');
		await expect(
			look('select count(*), count(*) filter (where false) from member')
		).rejects.toThrow('sql_same_names');
		expect((await look('select 1 as a, 2 as b')).rows).toEqual([{ a: 1, b: 2 }]);
	});

	it('returns changed rows when asked, up to the same limit', async () => {
		expect(await change(`update family set name = 'Returning' returning name`)).toEqual({
			rowCount: 1,
			rows: [{ name: 'Returning' }],
			cutShort: false
		});
		expect(await change(`update family set name = 'returning soon'`)).toEqual({
			rowCount: 1,
			rows: [],
			cutShort: false
		});
		const added = await change(
			`insert into family (name) select 'F' || n from generate_series(1, 600) n returning name`
		);
		expect(added).toMatchObject({ rowCount: 600, cutShort: true });
		expect(added.rows).toHaveLength(500);
		expect((await look('select count(*) as n from family')).rows).toEqual([{ n: 601 }]);
	});

	it('never reaches health notes, logins, keys or invitations', async () => {
		for (const table of TABLE_ACCESS.closed) {
			await expect(look(`select * from "${table}"`)).rejects.toThrow(/permission denied/);
			await expect(change(`delete from "${table}"`)).rejects.toThrow(/permission denied/);
		}
		// Nor by asking Postgres to become someone else on the way.
		await expect(
			look(
				`select set_config('role', 'none', true), query_to_xml('select * from member_private_note', true, false, '')`
			)
		).rejects.toThrow(/permission denied/);
	});

	it('can’t change who can sign in, or who sees whom', async () => {
		for (const statement of [
			`update member set email = 'x@example.com'`,
			`update member set category = 'junior'`,
			`update member set default_batch_id = null`,
			`update member set family_id = null`,
			`delete from family`,
			`insert into member (full_name, joining_date, category, email) values ('X', '2026-04-01', 'senior', 'x@example.com')`,
			`insert into member_guardian (member_id, name, phone, email) select id, 'X', '9000000001', 'x@example.com' from member`,
			`insert into member_guardian (member_id, guardian_member_id) select id, id from member`,
			`update member_guardian set email = 'x@example.com'`,
			`update member_guardian set guardian_member_id = member_id`,
			`update member_guardian set member_id = guardian_member_id`,
			`delete from member_guardian`,
			`update batch set instructor_user_id = null`,
			`update class_teacher set stand_in_user_id = teacher_user_id`,
			`update class_teacher set date = '2026-05-01'`,
			`delete from class_teacher`
		])
			await expect(change(statement), statement).rejects.toThrow(/permission denied/);
		await expect(
			change(`update member set full_name = 'Asha New', phone = '9000000001'`)
		).resolves.toMatchObject({ rowCount: 1 });
		await expect(
			change(
				`insert into member_guardian (member_id, name, phone) select id, 'Ravi', '9000000002' from member`
			)
		).resolves.toMatchObject({ rowCount: 1 });
	});

	it('leaves out exactly these columns when changing people, batches and teachers’ marks', async () => {
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
		const { rows } = (await db.execute(
			sql`select table_name, column_name from information_schema.columns where table_schema = 'public'`
		)) as unknown as { rows: { table_name: string; column_name: string }[] };
		const left = Object.entries(LIMITED_WRITES).map(([table, { update }]) => [
			table,
			rows
				.filter((r) => r.table_name === table && !update.includes(r.column_name))
				.map((r) => r.column_name)
				.sort()
		]);
		// A new column lands here: decide whether it can change who sees whom.
		expect(Object.fromEntries(left)).toEqual({
			batch: ['created_at', 'id', 'instructor_user_id'],
			class_teacher: [
				'batch_id',
				'date',
				'marked_by',
				'stand_in_user_id',
				'teacher_user_id',
				'updated_at'
			],
			family: ['created_at', 'id'],
			member: [
				'category',
				'created_at',
				'created_by',
				'default_batch_id',
				'email',
				'family_id',
				'id'
			],
			member_guardian: ['email', 'guardian_member_id', 'id', 'member_id']
		});
	});

	it('can’t delete closed rows by deleting what they hang from', async () => {
		await expect(change('delete from member')).rejects.toThrow(/permission denied/);
		expect(await db.select().from(memberPrivateNote)).toHaveLength(1);
		// Every table a deletion can spread to, however far, is one Claude may delete from anyway.
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
		const { rows } = (await db.execute(sql`
			with recursive spread as (
				select conrelid, confrelid from pg_constraint where contype = 'f' and confdeltype = 'c'
			), reach as (
				select c.oid as start, c.oid as here from pg_class c
				where c.relnamespace = 'public'::regnamespace
					and c.relname in (${sql.join(
						TABLE_ACCESS.change.map((name) => sql`${name}`),
						sql`, `
					)})
				union
				select reach.start, spread.conrelid from reach join spread on spread.confrelid = reach.here
			)
			select distinct here::regclass::text as name from reach
		`)) as unknown as { rows: { name: string }[] };
		const closed: string[] = [...TABLE_ACCESS.closed, ...TABLE_ACCESS.view];
		expect(rows.map((r) => r.name.replaceAll('"', '')).filter((n) => closed.includes(n))).toEqual(
			[]
		);
	});

	it('can’t rewrite who has which role, or what was done', async () => {
		await expect(change(`update user_profile set superadmin = true`)).rejects.toThrow(
			/permission denied/
		);
		await expect(change(`delete from audit_event`)).rejects.toThrow(/permission denied/);
		// Its data can hold the email someone was invited with, or another key's name.
		await expect(look(`select data from audit_event`)).rejects.toThrow(/permission denied/);
		await expect(look(`select via from audit_event`)).rejects.toThrow(/permission denied/);
		await expect(look(`select action, reason from audit_event`)).resolves.toBeTruthy();
	});

	it('changes nothing when only looking', async () => {
		await expect(look(`update family set name = 'X'`)).rejects.toThrow('sql_look_only');
		await expect(
			look(`with x as (update family set name = 'X' returning 1) select * from x`)
		).rejects.toThrow(/must be at the top level/);
		await expect(look(`select 1; commit; update family set name = 'X'`)).rejects.toThrow(
			/syntax error/
		);
		expect((await look('select name from family')).rows).toEqual([{ name: 'Test family' }]);
	});

	it('changes data when asked to, one statement at a time, and writes it down', async () => {
		expect(await change(`update family set name = 'New name'`)).toMatchObject({ rowCount: 1 });
		expect((await look('select name from family')).rows).toEqual([{ name: 'New name' }]);
		await expect(change(`update family set name = 'A'; delete from family`)).rejects.toThrow(
			/syntax error/
		);
		await expect(
			change(`with gone as (delete from charge returning id) update family set name = 'A'`)
		).rejects.toThrow('sql_with_change');
		await expect(
			change(`with f as (select id from family) update family set name = name from f where false`)
		).resolves.toMatchObject({ rowCount: 0 });
		for (const other of [
			'drop table family',
			`alter role hdyogfit_claude password 'x'`,
			'do $$ begin end $$'
		])
			await expect(change(other)).rejects.toThrow('sql_change_only');
		const events = await db.select().from(auditEvent).orderBy(auditEvent.createdAt);
		// What failed is written down too, as only tried.
		expect(events.map((e) => e.action)).toEqual([
			'database.change',
			'database.try',
			'database.try',
			'database.change'
		]);
		expect(events[0]).toMatchObject({
			action: 'database.change',
			actorUserId: claude.userId,
			via: 'Laptop',
			reason: 'Test',
			data: { statement: `update family set name = 'New name'` }
		});
	});
});
