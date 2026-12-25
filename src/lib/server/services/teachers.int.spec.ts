import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvent, batch, userProfile } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { applyMarks, closeSession, findVisitors, openRoster, pastRoster } from './attendance';
import { loadActor } from './access';
import { studioOverview } from './dashboard';
import { getMember, registerMember } from './members';
import { ForbiddenError, RuleError } from './errors';
import {
	listExpenses,
	lockMonth,
	recordExpense,
	reverseExpense,
	type ExpenseInput
} from './finance';
import { addCalendarException, createBatch, removeCalendarException } from './schedule';
import {
	classTeachersOn,
	listTeachers,
	markClassTeacher,
	teacherMonth,
	teacherPay
} from './teachers';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let tara: Actor;
let ravi: Actor;
let morningId: string;
let eveningId: string;

// A Monday and the Tuesday after it.
const MONDAY = '2026-06-01';
const TUESDAY = '2026-06-02';

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner', 'Asha');
	tara = await createUserWithRole(database, 'instructor', 'Tara');
	ravi = await createUserWithRole(database, 'instructor', 'Ravi');
	const add = async (name: string, startTime: string, endTime: string) =>
		(
			await createBatch(database, owner, {
				name,
				capacity: null,
				eligibility: 'all',
				activeFrom: '2026-04-01',
				weekdays: [1, 2, 3, 4, 5, 6],
				startTime,
				endTime,
				instructorUserId: tara.userId
			})
		).id;
	morningId = await add('Morning', '05:45', '06:45');
	eveningId = await add('Evening', '17:00', '18:00');
});

describe('a teacher’s own attendance', () => {
	type Input = Parameters<typeof markClassTeacher>[2];
	const mark = (status: Input['status'], more: Partial<Input> = {}) =>
		markClassTeacher(
			database,
			owner,
			{ batchId: eveningId, date: MONDAY, status, ...more },
			TUESDAY
		);
	const on = async (date = MONDAY) =>
		(await classTeachersOn(database.db, owner, date)).classes.map((c) => [
			c.batchName,
			c.teacher?.name,
			c.status,
			c.standIn?.name
		]);
	const month = (userId: string, actor = owner) =>
		teacherMonth(database.db, actor, userId, '2026-06', TUESDAY);
	const statusOn = async (userId: string, batchName: string, date: string) =>
		(await month(userId)).batches
			.find((b) => b.batchName === batchName)
			?.days.find((d) => d.date === date)?.status;

	it('is marked class by class by an owner, and can be changed or taken back', async () => {
		expect(await on()).toEqual([
			['Morning', 'Tara', null, undefined],
			['Evening', 'Tara', null, undefined]
		]);
		await mark('present');
		await mark('absent', { batchId: morningId });
		expect(await on()).toEqual([
			['Morning', 'Tara', 'absent', undefined],
			['Evening', 'Tara', 'present', undefined]
		]);
		await mark(null);
		expect((await on())[1][2]).toBeNull();
		const events = await database.db.select().from(auditEvent);
		expect(events.filter((e) => e.action === 'teacher.attendance')).toHaveLength(3);
	});

	it('counts each batch on its own, for that teacher and for owners', async () => {
		await mark('present');
		await mark('absent', { batchId: morningId });
		await addCalendarException(database, owner, {
			date: '2026-06-03',
			batchId: eveningId,
			kind: 'cancelled',
			reason: 'Teacher away'
		});
		for (const actor of [tara, owner]) {
			const { name, batches } = await month(tara.userId, actor);
			expect(name).toBe('Tara');
			expect(batches).toMatchObject([
				{ batchName: 'Morning', present: 0, absent: 1 },
				{ batchName: 'Evening', present: 1, absent: 0 }
			]);
		}
		expect(await statusOn(tara.userId, 'Evening', MONDAY)).toBe('present');
		expect(await statusOn(tara.userId, 'Evening', TUESDAY)).toBe('expected');
		expect(await statusOn(tara.userId, 'Evening', '2026-06-03')).toBe('closed');
		expect(await statusOn(tara.userId, 'Morning', '2026-06-03')).toBe('expected');
		expect(await statusOn(tara.userId, 'Evening', '2026-06-07')).toBe('none'); // Sunday
	});

	it('stays with the teacher it was marked for when the batch changes hands', async () => {
		await mark('present');
		await database.db
			.update(batch)
			.set({ instructorUserId: ravi.userId })
			.where(eq(batch.id, eveningId));
		expect((await on())[1]).toEqual(['Evening', 'Tara', 'present', undefined]);
		expect(await statusOn(tara.userId, 'Evening', MONDAY)).toBe('present');
		expect(await statusOn(tara.userId, 'Evening', TUESDAY)).toBe('none');
		expect(await statusOn(ravi.userId, 'Evening', MONDAY)).toBe('none');
		expect(await statusOn(ravi.userId, 'Evening', TUESDAY)).toBe('expected');
	});

	it('counts a finished class as held even if a holiday is added later', async () => {
		const { session } = await openRoster(database, owner, eveningId, MONDAY);
		await closeSession(database, owner, session.id, MONDAY);
		await addCalendarException(database, owner, {
			date: MONDAY,
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		expect(await statusOn(tara.userId, 'Evening', MONDAY)).toBe('expected');
		expect(await statusOn(tara.userId, 'Morning', MONDAY)).toBe('closed');
		await mark('present');
		await expect(mark('present', { batchId: morningId })).rejects.toEqual(
			new RuleError('no_class')
		);
	});

	it('lets a stand-in take that one class’s attendance, and nothing more', async () => {
		const pupil = await registerMember(database, owner, {
			fullName: 'Arjun Mehta',
			joiningDate: '2026-04-01',
			category: 'senior',
			defaultBatchId: eveningId,
			family: { kind: 'none' },
			guardians: []
		});
		const actor = async () => (await loadActor(database.db, ravi.userId))!;
		await expect(openRoster(database, await actor(), eveningId, TUESDAY)).rejects.toBeInstanceOf(
			ForbiddenError
		);

		// Leave can be planned the day before.
		await markClassTeacher(
			database,
			owner,
			{ batchId: eveningId, date: TUESDAY, status: 'absent', standInUserId: ravi.userId },
			MONDAY
		);
		const standIn = await actor();
		const { session, entries } = await openRoster(database, standIn, eveningId, TUESDAY);
		expect(entries.map((e) => e.fullName)).toEqual(['Arjun Mehta']);
		const [result] = await applyMarks(
			database,
			standIn,
			TUESDAY,
			[
				{
					opId: crypto.randomUUID(),
					sessionId: session.id,
					memberId: pupil.id,
					intended: 'present',
					baseVersion: 0
				}
			],
			TUESDAY
		);
		expect(result.result).toBe('applied');
		await closeSession(database, standIn, session.id, TUESDAY);
		const seen = await pastRoster(database.db, standIn, eveningId, TUESDAY, '2026-06-03');
		expect(seen.marks).toHaveLength(1);
		await expect(
			findVisitors(database.db, standIn, session.id, 'Arjun', '2026-06-03')
		).rejects.toEqual(new RuleError('class_not_today'));
		const home = await studioOverview(database.db, standIn, TUESDAY);
		expect(home.classes.map((c) => c.batchName)).toEqual(['Evening']);

		for (const [batchId, date] of [
			[eveningId, MONDAY],
			[morningId, TUESDAY]
		])
			await expect(pastRoster(database.db, standIn, batchId, date, TUESDAY)).rejects.toBeInstanceOf(
				ForbiddenError
			);
		expect(await getMember(database.db, standIn, pupil.id)).toBeNull();

		expect((await month(ravi.userId)).standIns).toEqual([
			{ batchId: eveningId, batchName: 'Evening', date: TUESDAY, insteadOf: 'Tara' }
		]);
		expect(await statusOn(tara.userId, 'Evening', TUESDAY)).toBe('absent');

		// The teacher came after all: the stand-in's access goes with it.
		await mark('present', { date: TUESDAY });
		await expect(openRoster(database, await actor(), eveningId, TUESDAY)).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});

	it('says when the month is locked and can no longer be changed', async () => {
		expect((await month(tara.userId)).locked).toBe(false);
		await lockMonth(database, owner, '2026-06');
		expect((await month(tara.userId)).locked).toBe(true);
		await expect(mark('present')).rejects.toEqual(new RuleError('month_locked'));
	});

	it('counts leave only once the class has passed, and never for a cancelled class', async () => {
		const WEDNESDAY = '2026-06-03';
		const leave = { batchId: eveningId, status: 'absent' as const, standInUserId: ravi.userId };
		await markClassTeacher(database, owner, { ...leave, date: WEDNESDAY }, TUESDAY);
		const evening = async (today: string) =>
			(await teacherMonth(database.db, owner, tara.userId, '2026-06', today)).batches[1];
		expect((await evening(TUESDAY)).absent).toBe(0);
		expect((await evening(TUESDAY)).days[2].status).toBe('absent');
		expect((await evening(WEDNESDAY)).absent).toBe(1);
		expect((await month(ravi.userId)).standIns).toHaveLength(1);

		const cancelled = await addCalendarException(database, owner, {
			date: WEDNESDAY,
			batchId: eveningId,
			kind: 'cancelled',
			reason: 'Teacher away'
		});
		expect((await evening(WEDNESDAY)).absent).toBe(0);
		expect((await evening(WEDNESDAY)).days[2].status).toBe('closed');
		expect((await month(ravi.userId)).standIns).toEqual([]);
		const standIn = (await loadActor(database.db, ravi.userId))!;
		await expect(openRoster(database, standIn, eveningId, WEDNESDAY)).rejects.toBeInstanceOf(
			ForbiddenError
		);

		// The class is back on: so is the plan for it.
		await removeCalendarException(database, owner, cancelled.id);
		expect((await month(ravi.userId)).standIns).toHaveLength(1);
	});

	it('keeps the stand-in when two people mark an unmarked class at once', async () => {
		const absent = { batchId: eveningId, date: TUESDAY, status: 'absent' as const };
		const pause = () => new Promise((done) => setTimeout(done, 400));
		let marks: Promise<void>[] = [];
		await database.transaction(async (tx) => {
			// Holding the batch stops the first mark from finishing until the second has begun.
			await tx.select().from(batch).where(eq(batch.id, eveningId)).for('update');
			marks = [
				markClassTeacher(database, owner, { ...absent, standInUserId: ravi.userId }, TUESDAY)
			];
			await pause();
			marks.push(markClassTeacher(database, owner, absent, TUESDAY));
			await pause();
		});
		await Promise.all(marks);
		expect((await month(ravi.userId)).standIns).toHaveLength(1);
	});

	it('keeps a chosen stand-in when the class is marked missed again', async () => {
		const missed = { batchId: eveningId, date: TUESDAY, status: 'absent' as const };
		await markClassTeacher(database, owner, { ...missed, standInUserId: ravi.userId }, TUESDAY);
		await markClassTeacher(database, owner, missed, TUESDAY);
		expect((await month(ravi.userId)).standIns).toHaveLength(1);
	});

	it('keeps a record for an owner who teaches a batch', async () => {
		await database.db
			.update(batch)
			.set({ instructorUserId: owner.userId })
			.where(eq(batch.id, eveningId));
		await mark('present');
		expect((await month(owner.userId)).batches).toMatchObject([
			{ batchName: 'Evening', present: 1 }
		]);

		// No longer an owner or a teacher: the record stays for the owners to open.
		const other = await createUserWithRole(database, 'owner', 'Bina');
		await database.db.update(batch).set({ instructorUserId: null });
		await database.db
			.update(userProfile)
			.set({ role: 'client' })
			.where(eq(userProfile.userId, owner.userId));
		expect((await month(owner.userId, other)).batches).toMatchObject([{ present: 1 }]);
		const parent = await createUserWithRole(database, 'client');
		await expect(month(parent.userId, other)).rejects.toEqual(new RuleError('not_found'));
	});

	it('starts a new extra class without the replacement of an earlier one', async () => {
		const SUNDAY = '2026-06-07';
		const add = () =>
			addCalendarException(database, owner, {
				date: SUNDAY,
				batchId: eveningId,
				kind: 'special',
				startTime: '10:00',
				endTime: '11:00',
				reason: null
			});
		const first = await add();
		await mark('absent', { date: SUNDAY, standInUserId: ravi.userId });
		expect((await month(ravi.userId)).standIns).toHaveLength(1);
		await removeCalendarException(database, owner, first.id);
		await add();
		expect((await on(SUNDAY))[0]).toEqual(['Evening', 'Tara', null, undefined]);
		expect((await month(ravi.userId)).standIns).toEqual([]);
	});

	it('lets an owner stand in, but not the teacher themselves or a parent', async () => {
		await mark('absent', { standInUserId: owner.userId });
		expect((await on())[1]).toEqual(['Evening', 'Tara', 'absent', 'Asha']);
		const parent = await createUserWithRole(database, 'client');
		for (const standInUserId of [tara.userId, parent.userId])
			await expect(mark('absent', { standInUserId })).rejects.toEqual(
				new RuleError('invalid_stand_in', 'standInUserId')
			);
	});

	it('can’t be changed in a locked month', async () => {
		await mark('present');
		await lockMonth(database, owner, '2026-06');
		for (const status of ['absent', null] as const)
			await expect(mark(status)).rejects.toMatchObject({ code: 'month_locked' });
		expect((await on())[1][2]).toBe('present');
	});

	it('refuses days that can’t be, classes without a teacher, and marks by a teacher', async () => {
		await expect(mark('present', { date: '2026-06-03' })).rejects.toEqual(
			new RuleError('future_day', 'date')
		);
		await expect(mark('absent', { date: '2026-06-07' })).rejects.toEqual(new RuleError('no_class'));
		await database.db.update(batch).set({ instructorUserId: null });
		await expect(mark('present')).rejects.toEqual(new RuleError('no_teacher'));
		await expect(
			markClassTeacher(
				database,
				tara,
				{ batchId: eveningId, date: MONDAY, status: 'present' },
				TUESDAY
			)
		).rejects.toBeInstanceOf(ForbiddenError);
		await expect(classTeachersOn(database.db, tara, MONDAY)).rejects.toBeInstanceOf(ForbiddenError);
		await expect(listTeachers(database.db, tara)).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('a teacher’s pay', () => {
	const pay = (more: Partial<ExpenseInput> = {}) =>
		recordExpense(database, owner, {
			spentOn: '2026-07-01',
			category: 'expense:other',
			amountPaise: 1000000,
			method: 'bank',
			note: 'Asked for a raise',
			teacherUserId: tara.userId,
			forMonth: '2026-06',
			...more
		});

	it('is an expense linked to the teacher and a month, which they can see', async () => {
		// Whatever was typed or filled in from a reminder, the books name the teacher.
		const june = await pay({ payee: 'Someone else' });
		const may = await pay({ spentOn: '2026-06-02', forMonth: '2026-05', amountPaise: 800000 });
		const wrong = await pay({ amountPaise: 5 });
		await reverseExpense(database, owner, wrong.id, 'Typed wrong', '2026-07-02');
		await pay({ teacherUserId: ravi.userId });

		const expected = [
			{ id: june.id, forMonth: '2026-06', paidOn: '2026-07-01', amountPaise: 1000000 },
			{ id: may.id, forMonth: '2026-05', paidOn: '2026-06-02', amountPaise: 800000 }
		];
		// Exactly these fields: an owner's note never reaches the teacher.
		expect(await teacherPay(database.db, tara, tara.userId)).toEqual(expected);
		expect(await teacherPay(database.db, owner, tara.userId)).toEqual(expected);
		const [listed] = await listExpenses(database.db, owner, '2026-06-01', '2026-07-01');
		expect(listed).toMatchObject({ payee: 'Tara', forMonth: '2026-05' });
		expect(june.payee).toBe('Tara');
	});

	it('is hidden from other teachers and from families', async () => {
		const parent = await createUserWithRole(database, 'client');
		for (const actor of [ravi, parent]) {
			await expect(teacherPay(database.db, actor, tara.userId)).rejects.toBeInstanceOf(
				ForbiddenError
			);
			await expect(teacherMonth(database.db, actor, tara.userId, '2026-06')).rejects.toBeInstanceOf(
				ForbiddenError
			);
		}
		await expect(teacherPay(database.db, parent, parent.userId)).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});

	it('needs a month and someone who teaches; other expenses carry neither', async () => {
		await expect(pay({ forMonth: null })).rejects.toEqual(
			new RuleError('invalid_month', 'forMonth')
		);
		await expect(pay({ forMonth: '2026-13' })).rejects.toEqual(
			new RuleError('invalid_month', 'forMonth')
		);
		await expect(pay({ teacherUserId: owner.userId })).rejects.toEqual(
			new RuleError('not_found', 'teacherUserId')
		);
		expect(await pay({ teacherUserId: null })).toMatchObject({
			teacherUserId: null,
			forMonth: null,
			payee: null
		});
	});
});
