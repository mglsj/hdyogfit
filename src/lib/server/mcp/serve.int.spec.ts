import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { betterAuth } from 'better-auth/minimal';
import { desc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { studioToday, weekdayOf } from '#lib/domain/calendar.ts';
import { addDays } from '#lib/format.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { apiKeyPlugin } from '../auth-options';
import * as schema from '../db/schema';
import { listActivity } from '../services/activity';
import { createKey, setKeyOn } from '../services/api-keys';
import { seedPackages } from '../services/packages';
import {
	claudeDatabaseUrl,
	createUserWithRole,
	resetDatabase,
	testDatabase
} from '../testing/database';
import { serveMcp } from './serve';

const database = testDatabase();
const { db } = database;
const keys = betterAuth({
	baseURL: 'http://localhost:5173',
	secret: 'only-for-tests-only-for-tests-only-for-tests',
	database: drizzleAdapter(db, { provider: 'pg', schema }),
	advanced: { database: { generateId: 'uuid' } },
	plugins: [apiKeyPlugin()]
}).api;
const options = { database, keys, claudeUrl: claudeDatabaseUrl() };
const ADDRESS = 'http://localhost:5173/mcp';

let mira: Actor;
let batchId: string;
let memberId: string;
let open: Client[] = [];

beforeEach(async () => {
	await resetDatabase(database);
	mira = { ...(await createUserWithRole(database, 'owner', 'Mira')), superadmin: true };
	await db
		.update(schema.userProfile)
		.set({ superadmin: true })
		.where(eq(schema.userProfile.userId, mira.userId));
	const [batch] = await db
		.insert(schema.batch)
		.values({ name: 'Morning', activeFrom: '2026-01-01' })
		.returning();
	batchId = batch.id;
	const [person] = await db
		.insert(schema.member)
		.values({
			fullName: 'Asha Test',
			phone: '9000000001',
			joiningDate: '2026-04-01',
			category: 'senior',
			defaultBatchId: batchId
		})
		.returning();
	memberId = person.id;
	await db.insert(schema.memberPrivateNote).values({ memberId, note: 'Bad knee' });
});
afterEach(async () => {
	await Promise.all(open.map((client) => client.close()));
	open = [];
});

async function connect(
	powers: { change?: boolean; database?: boolean } = {},
	era: 'auto' | 'legacy' = 'auto'
) {
	const { secret } = await createKey(db, keys, mira, {
		name: 'Laptop',
		change: false,
		database: false,
		...powers
	});
	const client = new Client(
		{ name: 'test', version: '1' },
		era === 'auto' ? { versionNegotiation: { mode: 'auto' } } : {}
	);
	await client.connect(
		new StreamableHTTPClientTransport(new URL(ADDRESS), {
			requestInit: { headers: { authorization: `Bearer ${secret}` } },
			fetch: (url, init) => serveMcp(new Request(url, init), options)
		})
	);
	open.push(client);
	const call = async (name: string, args: Record<string, unknown> = {}) => {
		const result = await client.callTool({ name, arguments: args });
		const [first] = result.content as { text: string }[];
		return { failed: result.isError === true, text: first.text };
	};
	return { client, call, tools: (await client.listTools()).tools.map((t) => t.name) };
}

describe('the address Claude connects to', () => {
	it('answers nobody without a working key', async () => {
		const ask = (headers: Record<string, string>) =>
			serveMcp(new Request(ADDRESS, { method: 'POST', headers, body: '{}' }), options);
		expect((await ask({})).status).toBe(401);
		expect((await ask({ authorization: 'Bearer hdyog_wrong' })).status).toBe(401);
		const { id, secret } = await createKey(db, keys, mira, {
			name: 'Laptop',
			change: true,
			database: true
		});
		expect((await ask({ 'x-api-key': secret })).status).not.toBe(401);
		expect((await ask({ authorization: secret })).status).not.toBe(401);
		// Asking too much is not the same as having the wrong key.
		await db.update(schema.apikey).set({ requestCount: 120, lastRequest: new Date() });
		const busy = await ask({ 'x-api-key': secret });
		expect(busy.status).toBe(429);
		expect(Number(busy.headers.get('retry-after'))).toBeGreaterThan(50);
		await db.update(schema.apikey).set({ requestCount: 0 });
		// A page on another website can't use it either.
		expect((await ask({ 'x-api-key': secret, origin: 'https://evil.example' })).status).toBe(403);
		await setKeyOn(database, mira, id, false);
		expect((await ask({ 'x-api-key': secret })).status).toBe(401);
	});

	it('offers only what the key may do, to newer and older Claude apps', async () => {
		for (const era of ['auto', 'legacy'] as const) {
			const { tools } = await connect({}, era);
			expect(tools).toContain('find_members');
			expect(tools).toContain('look_up_sql');
			expect(tools).not.toContain('edit_member');
			expect(tools).not.toContain('change_database');
		}
		const changer = await connect({ change: true });
		expect(changer.tools).toContain('record_payment');
		expect(changer.tools).not.toContain('change_database');
		expect((await connect({ database: true })).tools).toContain('change_database');
	});

	it('answers every look-up tool, and never with health notes', async () => {
		const { call } = await connect({ change: true, database: true });
		const asked: [string, Record<string, unknown>][] = [
			['studio_today', {}],
			['find_members', { search: 'asha' }],
			['member_details', { memberId }],
			['classes_on', { date: '2026-06-01' }],
			['calendar_changes', { from: '2026-06-01', to: '2026-06-30' }],
			['who_owes_fees', {}],
			['money_summary', { from: '2026-06-01', before: '2026-07-01' }],
			['recent_activity', {}],
			['describe_database', {}],
			['look_up_sql', { sql: 'select full_name from member' }]
		];
		for (const [name, args] of asked) {
			const { failed, text } = await call(name, args);
			expect(failed, `${name}: ${text}`).toBe(false);
			expect(text).not.toMatch(/Bad knee|privateNote|member_private_note/);
		}
		expect((await call('member_details', { memberId })).text).toContain('9000000001');
		expect(await call('look_up_sql', { sql: 'select * from member_private_note' })).toEqual({
			failed: true,
			text: expect.stringContaining('permission denied')
		});
	});

	it('never names the other keys', async () => {
		const other = await createKey(db, keys, mira, {
			name: 'Secret phone',
			change: true,
			database: false
		});
		await db.insert(schema.auditEvent).values({
			actorUserId: mira.userId,
			action: 'member.update',
			entity: 'member',
			entityId: memberId,
			via: 'Secret phone',
			viaKeyId: other.id
		});
		const { call } = await connect({ change: true });
		await call('edit_member', { memberId, reason: 'Test', address: 'Lane 3' });
		const { failed, text } = await call('recent_activity');
		expect(failed).toBe(false);
		expect(text).toContain('"via":"Laptop"');
		expect(text).toContain('"via":"another key"');
		expect(text).not.toContain('Secret phone');
		const log = await call('look_up_sql', {
			sql: 'select action, reason, via_key_id from audit_event'
		});
		expect(log.failed).toBe(false);
		expect(log.text).not.toContain('Secret phone');
		expect((await call('look_up_sql', { sql: 'select via from audit_event' })).failed).toBe(true);
		// The superadmin still sees which key it was.
		const { rows } = await listActivity(db, mira);
		expect(rows.find((r) => r.action === 'key.create' && r.target === 'Secret phone')).toBeTruthy();
	});

	it('changes only what was asked, by the app’s rules, under the key’s name', async () => {
		const { call } = await connect({ change: true });
		const edit = { memberId, reason: 'Asked by Mira' };
		expect(await call('edit_member', { ...edit, address: 'Lane 2' })).toMatchObject({
			failed: false
		});
		const [person] = await db.select().from(schema.member);
		expect(person).toMatchObject({ fullName: 'Asha Test', phone: '9000000001', address: 'Lane 2' });
		const [note] = await db.select().from(schema.memberPrivateNote);
		expect(note.note).toBe('Bad knee');
		const [key] = await db.select().from(schema.apikey);
		const events = await db
			.select()
			.from(schema.auditEvent)
			.where(eq(schema.auditEvent.action, 'member.update'));
		expect(events).toMatchObject([{ actorUserId: mira.userId, via: 'Laptop', viaKeyId: key.id }]);

		expect((await call('edit_member', { ...edit, phone: '12' })).failed).toBe(true);
	});

	it('never changes who can sign in', async () => {
		const { call } = await connect({ change: true });
		const adult = { category: 'senior', defaultBatchId: batchId, joiningDate: '2026-04-01' };
		const kid = { ...adult, category: 'junior' };
		const parent = { name: 'Ravi Test', phone: '9000000002' };
		await db.update(schema.member).set({ email: 'asha@example.com' });
		const [child] = await db
			.insert(schema.member)
			.values({ ...kid, category: 'junior', fullName: 'Kid Test' })
			.returning();
		await db
			.insert(schema.memberGuardian)
			.values({ ...parent, memberId: child.id, email: 'ravi@example.com' });

		const edit = { memberId: child.id, reason: 'Test' };
		const refused: [string, Record<string, unknown>][] = [
			['edit_member', { ...edit, guardians: [{ ...parent, email: 'new@example.com' }] }],
			['edit_member', { ...edit, guardians: [parent] }],
			['edit_member', { ...edit, guardians: [{ guardianMemberId: memberId }] }],
			['edit_member', { ...edit, category: 'senior' }],
			[
				'add_member',
				{ ...kid, fullName: 'New', guardians: [{ ...parent, email: 'x@example.com' }] }
			],
			['add_member', { ...kid, fullName: 'New', guardians: [{ guardianMemberId: memberId }] }]
		];
		for (const [name, args] of refused)
			expect(await call(name, args), JSON.stringify(args)).toEqual({
				failed: true,
				text: expect.stringContaining('who can sign in')
			});
		// Two sign-ins can't be passed off as one oddly written email.
		const [twoWays] = await db
			.insert(schema.member)
			.values({ ...kid, category: 'junior', fullName: 'Two Ways' })
			.returning();
		await db.insert(schema.memberGuardian).values([
			{ memberId: twoWays.id, guardianMemberId: memberId },
			{ ...parent, memberId: twoWays.id, email: 'zed@example.com' }
		]);
		const merged = [memberId, 'zed@example.com'].sort().join();
		expect(
			await call('edit_member', {
				memberId: twoWays.id,
				reason: 'Test',
				guardians: [{ ...parent, email: merged }]
			})
		).toMatchObject({ failed: true });

		// An email isn't among the things these tools take, and they say so.
		for (const [name, args] of [
			['edit_member', { memberId, reason: 'Test', email: 'new@example.com' }],
			['edit_member', { memberId, reason: 'Test' }],
			['add_member', { ...adult, fullName: 'New Adult', email: 'new@example.com' }]
		] as [string, Record<string, unknown>][])
			expect((await call(name, args)).failed, name).toBe(true);
		const emails = await db.select({ email: schema.member.email }).from(schema.member);
		expect(emails.map((e) => e.email).filter(Boolean)).toEqual(['asha@example.com']);

		const kept = { ...parent, email: 'ravi@example.com', relation: 'Father' };
		expect(await call('edit_member', { ...edit, guardians: [kept] })).toMatchObject({
			failed: false
		});
		expect(
			await call('add_member', { ...kid, fullName: 'New Kid', guardians: [parent] })
		).toMatchObject({ failed: false });
		// An adult's emergency contact sees nothing, so it can be another member.
		const friend = {
			...adult,
			fullName: 'New Friend',
			guardians: [{ guardianMemberId: memberId }]
		};
		expect(await call('add_member', friend)).toMatchObject({ failed: false });

		// What a contact can't keep is refused, never dropped.
		const contact = { name: 'Meera', phone: '9000000009' };
		for (const guardians of [
			[{ ...contact, email: 'meera@example.com' }],
			[{ guardianMemberId: memberId, email: 'meera@example.com' }],
			[{ guardianMemberId: memberId, ...contact }]
		]) {
			const refused = { failed: true, text: expect.stringContaining('would not be saved') };
			expect(await call('add_member', { ...friend, guardians })).toEqual(refused);
			expect(await call('edit_member', { memberId, reason: 'Test', guardians })).toMatchObject({
				failed: true
			});
		}
	});

	it('makes every kind of change it offers', async () => {
		await seedPackages(db, '2026-01-01');
		const teacher = await createUserWithRole(database, 'instructor', 'Tara');
		const standIn = await createUserWithRole(database, 'instructor', 'Sunil');
		await db
			.update(schema.batch)
			.set({ instructorUserId: teacher.userId })
			.where(eq(schema.batch.id, batchId));
		const today = studioToday();
		const freeDay = addDays(today, 6);
		const everyDay = [1, 2, 3, 4, 5, 6, 7];
		const times = { batchId, startTime: '06:00', endTime: '07:00' };
		await db.insert(schema.batchSchedule).values([
			{ ...times, effectiveFrom: '2026-01-01', weekdays: everyDay },
			{
				...times,
				effectiveFrom: today,
				weekdays: everyDay.filter((d) => d !== weekdayOf(freeDay))
			}
		]);
		const { call, tools } = await connect({ change: true });
		const date = '2026-06-01';
		const asked: [string, Record<string, unknown>][] = [
			[
				'add_member',
				{ fullName: 'New', category: 'senior', defaultBatchId: batchId, joiningDate: date }
			],
			['edit_member', { memberId, reason: 'Test', gender: 'female' }],
			[
				'start_plan',
				{ kind: 'per_class', packageId: 'senior', memberIds: [memberId], startDate: '2026-05-01' }
			],
			['mark_attendance', { memberId, batchId, date, status: 'present', version: 0 }],
			['record_payment', { requestId: crypto.randomUUID(), memberId, receivedOn: date, upi: 50 }],
			[
				'record_expense',
				{
					requestId: crypto.randomUUID(),
					spentOn: date,
					category: 'expense:rent',
					amount: 900,
					method: 'cash'
				}
			],
			['mark_teacher', { batchId, date, status: 'absent', standInUserId: standIn.userId }],
			['add_calendar_change', { kind: 'holiday', date: addDays(today, 3), reason: 'Festival' }],
			[
				'move_class',
				{
					batchId,
					date: addDays(today, 5),
					toDate: freeDay,
					startTime: '17:00',
					endTime: '18:00'
				}
			],
			['post_notice', { title: 'Hello', startsOn: today }],
			['set_member_active', { memberId, active: false, reason: 'Moved away' }]
		];
		for (const [name, args] of asked) {
			const { failed, text } = await call(name, args);
			expect(failed, `${name}: ${text}`).toBe(false);
		}
		// Looked at before the mark above: someone else's newer mark is never overwritten.
		const stale = { memberId, batchId, date, status: 'absent', version: 0 };
		expect((await call('mark_attendance', stale)).failed).toBe(true);
		const seen = JSON.parse(
			(await call('member_details', { memberId, month: '2026-06' })).text
		) as {
			attendance: { days: { date: string; version?: number }[] };
		};
		const { version } = seen.attendance.days.find((d) => d.date === date)!;
		expect(await call('mark_attendance', { ...stale, version })).toMatchObject({ failed: false });

		const absent = { batchId, date, status: 'absent' };
		const standsIn = async () =>
			(await db.select().from(schema.classTeacher)).map((c) => c.standInUserId);
		await call('mark_teacher', absent);
		expect(await standsIn()).toEqual([standIn.userId]);
		await call('mark_teacher', { ...absent, standInUserId: null });
		expect(await standsIn()).toEqual([null]);
		for (const status of ['present', null])
			expect(
				await call('mark_teacher', { batchId, date, status, standInUserId: standIn.userId })
			).toEqual({ failed: true, text: expect.stringContaining('absent') });
		expect((await call('mark_teacher', { batchId, date, status: null })).failed).toBe(false);
		expect(await standsIn()).toEqual([]);
		expect((await call('mark_teacher', { batchId, date, status: null })).failed).toBe(true);

		// A calendar change that changes nothing isn't reported as made.
		const calendar = (args: object) => call('add_calendar_change', { batchId, ...args });
		const off = { kind: 'cancelled', date: addDays(today, 10) };
		const later = { kind: 'rescheduled', startTime: '08:00', endTime: '09:00' };
		expect((await calendar({ ...off, startTime: '08:00' })).failed).toBe(true);
		expect((await calendar(off)).failed).toBe(false);
		expect((await calendar({ ...later, date: off.date })).failed).toBe(true);
		expect((await calendar({ ...later, date: addDays(today, 11) })).failed).toBe(false);
		const again = { ...later, startTime: '08:30', date: addDays(today, 11) };
		expect((await calendar(again)).failed).toBe(true);
		expect((await calendar({ ...off, date: again.date })).failed).toBe(false);
		// A class that has been held and finished keeps its times whatever is added.
		const held = { batchId, date: '2026-06-03' };
		await db
			.insert(schema.classSession)
			.values({ ...held, startTime: '06:00', endTime: '07:00', status: 'closed' });
		for (const change of [off, later])
			expect(await calendar({ ...change, date: held.date })).toEqual({
				failed: true,
				text: expect.stringContaining('change nothing')
			});
		// Nor is there room for an extra one, even if the timetable has since dropped that day.
		const dropped = addDays(freeDay, 14);
		await db.insert(schema.classSession).values({
			batchId,
			date: dropped,
			startTime: '06:00',
			endTime: '07:00',
			status: 'closed'
		});
		expect((await calendar({ ...later, kind: 'special', date: dropped })).failed).toBe(true);
		expect((await calendar({ ...off, date: addDays(freeDay, 7) })).failed).toBe(true);
		const extra = { ...later, kind: 'special', date: addDays(freeDay, 7) };
		const cut = (activeUntil: string | null) =>
			db.update(schema.batch).set({ activeUntil }).where(eq(schema.batch.id, batchId));
		await cut(addDays(freeDay, 6));
		expect((await calendar(extra)).failed).toBe(true);
		await cut(null);
		expect((await calendar(extra)).failed).toBe(false);
		expect((await calendar({ ...off, date: extra.date })).failed).toBe(true);
		expect((await calendar({ ...off, batchId: null, date: addDays(today, 12) })).failed).toBe(true);

		const [holiday] = await db
			.select()
			.from(schema.calendarException)
			.where(eq(schema.calendarException.kind, 'holiday'));
		expect((await call('remove_calendar_change', { id: holiday.id })).failed).toBe(false);

		const looks = (await connect()).tools;
		expect(tools.filter((name) => !looks.includes(name)).sort()).toEqual(
			[...asked.map(([name]) => name), 'remove_calendar_change'].sort()
		);
	});

	it('says so when the member, class or entry doesn’t exist', async () => {
		const { call } = await connect({ change: true });
		const nobody = crypto.randomUUID();
		const date = '2026-06-01';
		for (const [name, args] of [
			['member_details', { memberId: nobody }],
			['edit_member', { memberId: nobody, reason: 'Test' }],
			['set_member_active', { memberId: nobody, active: false }],
			['start_plan', { kind: 'monthly', packageId: 'none', memberIds: [nobody], startDate: date }],
			['record_payment', { requestId: nobody, memberId: nobody, receivedOn: date, cash: 5 }],
			['mark_attendance', { memberId: nobody, batchId, date, status: 'present', version: 0 }],
			['mark_teacher', { batchId: nobody, date, status: 'present' }],
			['move_class', { batchId: nobody, date, toDate: '2026-06-02' }],
			['remove_calendar_change', { id: nobody }]
		] as [string, Record<string, unknown>][])
			expect((await call(name, args)).failed, name).toBe(true);
		const events = await db.select().from(schema.auditEvent);
		expect(events.map((e) => e.action)).toEqual(['key.create']);
	});

	it('puts a payment on whoever pays when it is saved', async () => {
		const { call } = await connect({ change: true });
		const [home] = await db.insert(schema.family).values({ name: 'Test' }).returning();
		let paying: ReturnType<typeof call>;
		await database.transaction(async (tx) => {
			await tx.update(schema.member).set({ familyId: home.id });
			paying = call('record_payment', {
				requestId: crypto.randomUUID(),
				memberId,
				receivedOn: '2026-06-01',
				cash: 10
			});
			// Long enough to have read the old payer, if it didn't wait its turn.
			await new Promise((done) => setTimeout(done, 700));
		});
		expect((await paying!).failed).toBe(false);
		const [saved] = await db.select().from(schema.payment);
		expect(saved.party).toBe(`family:${home.id}`);
	});

	it('asks which family a payment is for when another one pays for the plan', async () => {
		const { call } = await connect({ change: true });
		const [other] = await db.insert(schema.family).values({ name: 'Rao' }).returning();
		await seedPackages(db, '2026-01-01');
		const [plan] = await db
			.insert(schema.membership)
			.values({
				kind: 'per_class',
				packageId: 'senior',
				startDate: '2026-05-01',
				party: `family:${other.id}`,
				createdBy: mira.userId
			})
			.returning();
		await db.insert(schema.membershipMember).values({ membershipId: plan.id, memberId });
		const payment = {
			requestId: crypto.randomUUID(),
			memberId,
			receivedOn: '2026-06-01',
			cash: 10
		};
		const asked = await call('record_payment', payment);
		expect(asked.failed).toBe(true);
		expect(asked.text).toContain('Rao family');
		expect(asked.text).toContain('Asha Test');
		expect(await db.select().from(schema.payment)).toEqual([]);
		// Someone who has nothing to do with them can't be chosen.
		expect(
			(await call('record_payment', { ...payment, payer: `family:${mira.userId}` })).failed
		).toBe(true);
		const answer = { ...payment, payer: `family:${other.id}` };
		expect((await call('record_payment', answer)).failed).toBe(false);
		// Sent again after that plan no longer needs paying: still the same payment.
		await db.update(schema.membership).set({ endedOn: '2026-05-31' });
		expect((await call('record_payment', answer)).failed).toBe(false);
		// The same request for someone else is a mistake, not a repeat.
		const [someone] = await db
			.insert(schema.member)
			.values({ ...(await db.select().from(schema.member))[0], id: crypto.randomUUID() })
			.returning();
		expect((await call('record_payment', { ...payment, memberId: someone.id })).failed).toBe(true);
		const saved = await db.select().from(schema.payment);
		expect(saved.map((p) => p.party)).toEqual([`family:${other.id}`]);
	});

	it('saves a payment once however often it is sent', async () => {
		const { call } = await connect({ change: true });
		const payment = {
			requestId: crypto.randomUUID(),
			memberId,
			receivedOn: '2026-06-01',
			cash: 500.5
		};
		expect((await call('record_payment', payment)).failed).toBe(false);
		expect((await call('record_payment', payment)).failed).toBe(false);
		for (const other of [{ cash: 700 }, { upi: 1 }, { receivedOn: '2026-06-02' }, { note: 'x' }])
			expect(await call('record_payment', { ...payment, ...other })).toEqual({
				failed: true,
				text: expect.stringContaining('earlier details')
			});
		const rent = {
			requestId: crypto.randomUUID(),
			spentOn: '2026-06-01',
			category: 'expense:rent',
			amount: 900,
			method: 'cash'
		};
		expect((await call('record_expense', rent)).failed).toBe(false);
		expect((await call('record_expense', rent)).failed).toBe(false);
		const teacher = await createUserWithRole(database, 'instructor', 'Sunil');
		const pay = { teacherUserId: teacher.userId, forMonth: '2026-05' };
		for (const half of [
			{ forMonth: pay.forMonth, payee: 'Sunil' },
			{ teacherUserId: pay.teacherUserId },
			{ ...pay, payee: 'Someone' }
		])
			expect(
				await call('record_expense', { ...rent, requestId: crypto.randomUUID(), ...half })
			).toEqual({ failed: true, text: expect.stringContaining('teacher’s pay') });
		expect((await call('record_expense', { ...rent, amount: 950 })).failed).toBe(true);
		expect((await call('record_expense', { ...rent, payee: 'Someone' })).failed).toBe(true);
		expect(await db.select().from(schema.expense)).toHaveLength(1);

		// An id in capitals is the same person, not another payer.
		const shouted = {
			...payment,
			requestId: crypto.randomUUID(),
			memberId: memberId.toUpperCase(),
			cash: 1
		};
		expect((await call('record_payment', shouted)).failed).toBe(false);
		const payers = await db.selectDistinct({ party: schema.payment.party }).from(schema.payment);
		expect(payers).toEqual([{ party: `member:${memberId}` }]);
		const legs = await db
			.select()
			.from(schema.paymentLeg)
			.orderBy(desc(schema.paymentLeg.amountPaise));
		expect(legs.map((l) => l.amountPaise)).toEqual([50050, 100]);
	});
});
