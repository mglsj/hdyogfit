import { beforeEach, expect, it } from 'vitest';
import {
	attendanceOp,
	auditEvent,
	batch,
	classSession,
	family,
	payment,
	member
} from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import type { Actor } from '#lib/domain/permissions.ts';
import { setPreferences } from './access';
import { addExpenseCategory, lockMonth, saveReminder } from './finance';
import { activityPeople, listActivity } from './activity';
import { ForbiddenError } from './errors';

const database = testDatabase();
const { db } = database;
let owner: Actor;
beforeEach(async () => {
	await resetDatabase(database);
	owner = { ...(await createUserWithRole(database, 'owner', 'Mira')), superadmin: true };
});

it('pages newest first through ties and retains unknown events', async () => {
	const [person] = await db
		.insert(member)
		.values({
			fullName: 'Rani',
			phone: '9111111111',
			joiningDate: '2026-01-01',
			category: 'senior'
		})
		.returning();
	const event = { actorUserId: owner.userId, entity: 'member', entityId: person.id };
	await db.insert(auditEvent).values([
		{ ...event, action: 'member.register', createdAt: new Date('2026-01-01') },
		{ ...event, action: 'member.update', reason: 'Phone', createdAt: new Date('2026-01-02') },
		{ ...event, action: 'future.action', actorUserId: null, createdAt: new Date('2026-01-02') }
	]);
	const first = await listActivity(db, owner, { limit: 1 });
	expect(first.rows).toHaveLength(1);
	const rest = await listActivity(db, owner, { before: first.next! });
	expect(rest.next).toBeNull();
	const rows = [...first.rows, ...rest.rows];
	expect(rows.map((r) => r.action).sort()).toEqual([
		'future.action',
		'member.register',
		'member.update'
	]);
	expect(rows[2]).toMatchObject({
		action: 'member.register',
		target: 'Rani',
		href: '/members/' + person.id,
		who: { name: 'Mira' }
	});
	expect(rows.find((r) => r.action === 'future.action')).toMatchObject({
		area: 'settings',
		target: null,
		who: null
	});
	expect((await listActivity(db, owner, { area: 'members' })).rows.map((r) => r.reason)).toEqual([
		'Phone',
		null
	]);
});

it('groups attendance by person and class before filtering and paging', async () => {
	const teacher = await createUserWithRole(database, 'instructor', 'Dev');
	const [group] = await db
		.insert(batch)
		.values({ name: 'Morning', activeFrom: '2026-01-01' })
		.returning();
	const [a, b] = await db
		.insert(classSession)
		.values(
			['2026-01-01', '2026-01-02'].map((date) => ({
				batchId: group.id,
				date,
				startTime: '06:00',
				endTime: '07:00'
			}))
		)
		.returning();
	const mark = (sessionId: string, actor: Actor, intended: 'present' | 'absent') => ({
		sessionId,
		submittedBy: actor.userId,
		opId: crypto.randomUUID(),
		memberId: crypto.randomUUID(),
		intended,
		result: 'applied' as const
	});
	await db.insert(attendanceOp).values([
		mark(a.id, teacher, 'present'),
		mark(a.id, teacher, 'absent'),
		mark(b.id, teacher, 'present'),
		mark(a.id, owner, 'present'),
		// Held for a decision or turned down: not recorded attendance.
		{ ...mark(a.id, teacher, 'present'), result: 'review' as const },
		{ ...mark(a.id, teacher, 'absent'), result: 'rejected' as const }
	]);
	await setPreferences(db, owner.userId, { locale: 'hi' });
	expect((await listActivity(db, owner, { area: 'attendance' })).rows).toHaveLength(3);
	const { rows } = await listActivity(db, owner, { who: teacher.userId });
	expect(rows).toHaveLength(2);
	expect(rows).toContainEqual(
		expect.objectContaining({ target: 'Morning · 2026-01-01', present: 1, absent: 1 })
	);
	expect((await activityPeople(db, owner)).map((p) => p.name)).toEqual(['Dev', 'Mira']);
});

it('logs preferences, categories and reminders', async () => {
	await setPreferences(db, owner.userId, { locale: 'en' });
	const category = await addExpenseCategory(database, owner, { nameEn: 'Water' });
	await saveReminder(database, owner, {
		category,
		title: 'Water bill',
		dayOfMonth: 5,
		amountPaise: 2500
	});
	const { rows } = await listActivity(db, owner, { who: owner.userId });
	expect(rows.map((r) => r.action)).toEqual([
		'reminder.save',
		'expense_category.add',
		'settings.update'
	]);
	expect(rows[0]).toMatchObject({ target: 'Water bill', amountPaise: 2500 });
	expect(rows[1].target).toBe('Water');
});

it('links a month lock to that month in Finance', async () => {
	await lockMonth(database, owner, '2026-04');
	const { rows } = await listActivity(db, owner, { who: owner.userId });
	expect(rows[0]).toMatchObject({ action: 'month.lock', href: '/finance?month=2026-04' });
});

it.each(['instructor', 'client'] as const)('denies %s both queries', async (role) => {
	const actor = await createUserWithRole(database, role);
	await expect(listActivity(db, actor, {})).rejects.toThrow(ForbiddenError);
	await expect(activityPeople(db, actor)).rejects.toThrow(ForbiddenError);
});

it('resolves family payers and links to the payment receipt even on cancellation', async () => {
	const [payer] = await db.insert(family).values({ name: 'Rao' }).returning();
	const [receipt] = await db
		.insert(payment)
		.values({
			opId: crypto.randomUUID(),
			receiptNumber: 'TEST-001',
			party: 'family:' + payer.id,
			receivedOn: '2026-01-02',
			totalPaise: 120000,
			snapshot: {}
		})
		.returning();
	await db.insert(auditEvent).values({
		actorUserId: owner.userId,
		action: 'payment.void',
		entity: 'payment',
		entityId: receipt.id,
		reason: 'Duplicate'
	});
	const { rows } = await listActivity(db, owner, { area: 'money' });
	expect(rows).toMatchObject([
		{
			target: 'Rao family',
			amountPaise: 120000,
			reason: 'Duplicate',
			href: '/finance/receipts/' + receipt.id
		}
	]);
});
