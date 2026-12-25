import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvent, classSession, periodLock } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import {
	addCalendarException,
	classesOn,
	createBatch,
	listBatches,
	listCalendarExceptions,
	moveClass,
	removeCalendarException,
	setBatchSchedule,
	updateBatch,
	type MoveInput
} from './schedule';
import { applyMarks, attendanceMonth, closeSession, openRoster } from './attendance';
import { attendanceReviews, resolveAttendanceReview } from './attention';
import { ForbiddenError, RuleError } from './errors';
import { attendanceRegister } from './reports';
import { registerMember } from './members';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
});

const morningInput = {
	name: 'Morning',
	capacity: 30,
	eligibility: 'all' as const,
	activeFrom: '2026-04-01',
	weekdays: [1, 2, 3, 4, 5, 6],
	startTime: '05:45',
	endTime: '06:45',
	instructorUserId: null
};

describe('schedule service', () => {
	it('creates a batch whose classes run on its weekdays', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		expect(await classesOn(database.db, '2026-06-01')).toEqual([
			expect.objectContaining({
				batchId: id,
				batchName: 'Morning',
				startTime: '05:45',
				status: 'scheduled'
			})
		]);
		expect(await classesOn(database.db, '2026-06-07')).toEqual([]);
	});

	it('keeps old timings for past dates after a schedule change', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await setBatchSchedule(
			database,
			owner,
			{
				batchId: id,
				effectiveFrom: '2026-07-01',
				weekdays: [1, 2, 3, 4, 5],
				startTime: '06:00',
				endTime: '07:00'
			},
			'2026-06-01'
		);
		expect((await classesOn(database.db, '2026-06-30'))[0].startTime).toBe('05:45');
		expect((await classesOn(database.db, '2026-07-01'))[0].startTime).toBe('06:00');
		// Saturday dropped from July
		expect(await classesOn(database.db, '2026-07-04')).toEqual([]);
		const [listed] = await listBatches(database.db);
		expect(listed.schedules.map((s) => s.effectiveFrom)).toEqual(['2026-04-01', '2026-07-01']);
	});

	it('cancels classes on a holiday and restores them when the holiday is removed', async () => {
		await createBatch(database, owner, morningInput);
		const { id } = await addCalendarException(database, owner, {
			date: '2026-11-09',
			batchId: null,
			kind: 'holiday',
			reason: 'Diwali'
		});
		expect((await classesOn(database.db, '2026-11-09'))[0]).toMatchObject({
			status: 'cancelled',
			reason: 'Diwali'
		});
		await removeCalendarException(database, owner, id);
		expect((await classesOn(database.db, '2026-11-09'))[0].status).toBe('scheduled');
	});

	it('only lets owners change batches and the calendar', async () => {
		await expect(createBatch(database, instructor, morningInput)).rejects.toBeInstanceOf(
			ForbiddenError
		);
		await expect(
			addCalendarException(database, instructor, {
				date: '2026-11-09',
				batchId: null,
				kind: 'holiday',
				reason: 'Diwali'
			})
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('schedule service: timetable history', () => {
	const change = (batchId: string, effectiveFrom: string) => ({
		batchId,
		effectiveFrom,
		weekdays: [1, 2, 3],
		startTime: '07:00',
		endTime: '08:00'
	});

	it('refuses a timing change dated before today, so past classes keep their timings', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await expect(
			setBatchSchedule(database, owner, change(id, '2026-05-01'), '2026-06-01')
		).rejects.toEqual(new RuleError('schedule_date_in_past', 'effectiveFrom'));
		expect((await classesOn(database.db, '2026-05-04'))[0].startTime).toBe('05:45');
	});

	it('refuses to rewrite a timetable that has already started today', async () => {
		const { id } = await createBatch(database, owner, {
			...morningInput,
			activeFrom: '2026-06-01'
		});
		await expect(
			setBatchSchedule(database, owner, change(id, '2026-06-01'), '2026-06-01')
		).rejects.toEqual(new RuleError('schedule_date_in_past', 'effectiveFrom'));
	});

	it('refuses a timing change for a batch that does not exist', async () => {
		await expect(
			setBatchSchedule(database, owner, change(crypto.randomUUID(), '2026-07-01'), '2026-06-01')
		).rejects.toEqual(new RuleError('not_found'));
	});

	it('stops counting absences of a class the new timetable drops', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		const { session } = await openRoster(database, owner, id, '2026-06-04');
		await setBatchSchedule(database, owner, change(id, '2026-06-04'), '2026-06-04');
		const [kept] = await database.db
			.select()
			.from(classSession)
			.where(eq(classSession.id, session.id));
		expect(kept.status).toBe('cancelled');
	});

	it('won’t end a batch inside a locked month', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await database.db.insert(periodLock).values({ month: '2026-06', lockedBy: owner.userId });
		const { name, capacity, eligibility, instructorUserId } = morningInput;
		const input = { name, capacity, eligibility, instructorUserId };
		await expect(
			updateBatch(database, owner, id, { ...input, activeUntil: '2026-05-20' }, '2026-07-01')
		).rejects.toEqual(new RuleError('month_locked'));
		// Other details can still be changed.
		await updateBatch(database, owner, id, { ...input, activeUntil: null }, '2026-07-01');
		await updateBatch(database, owner, id, { ...input, activeUntil: '2026-07-20' }, '2026-07-01');
	});

	it('records the reason for a timing change', async () => {
		const { id } = await createBatch(database, owner, morningInput);
		await setBatchSchedule(
			database,
			owner,
			{ ...change(id, '2026-07-01'), reason: 'Summer timings' },
			'2026-06-01'
		);
		const [event] = await database.db
			.select()
			.from(auditEvent)
			.where(eq(auditEvent.action, 'batch.schedule'));
		expect(event.reason).toBe('Summer timings');
	});

	describe('moving one class to another day', () => {
		const SATURDAY = '2026-06-06';
		const SUNDAY = '2026-06-07';
		let batchId: string;
		beforeEach(async () => {
			batchId = (await createBatch(database, owner, morningInput)).id;
		});
		const move = (extra: Partial<MoveInput> = {}) =>
			moveClass(
				database,
				owner,
				{
					batchId,
					date: SATURDAY,
					toDate: SUNDAY,
					reason: 'Teacher away',
					...extra
				},
				'2026-03-01'
			);
		const on = async (date: string) =>
			(await classesOn(database.db, date)).map((c) => [c.status, c.startTime, c.endTime]);

		it('cancels it on its own day and holds it on the new one, at its usual time', async () => {
			await move();
			expect(await on(SATURDAY)).toEqual([['cancelled', '05:45', '06:45']]);
			expect(await on(SUNDAY)).toEqual([['special', '05:45', '06:45']]);
			expect(await listCalendarExceptions(database.db, SATURDAY, SUNDAY)).toMatchObject([
				{ kind: 'cancelled', otherDate: SUNDAY, reason: 'Teacher away' },
				{ kind: 'special', otherDate: SATURDAY, reason: 'Teacher away' }
			]);
		});

		it('can give it another time', async () => {
			await move({ startTime: '08:00', endTime: '09:00' });
			expect(await on(SUNDAY)).toEqual([['special', '08:00', '09:00']]);
			await expect(move({ startTime: '08:00' })).rejects.toEqual(
				new RuleError('times_required', 'endTime')
			);
		});

		it('is undone on both days at once, from either of them', async () => {
			for (const index of [0, 1]) {
				await move();
				const both = await listCalendarExceptions(database.db, SATURDAY, SUNDAY);
				await removeCalendarException(database, owner, both[index].id);
				expect(await on(SATURDAY)).toEqual([['scheduled', '05:45', '06:45']]);
				expect(await on(SUNDAY)).toEqual([]);
			}
		});

		it('refuses days that make no sense, and changes nothing', async () => {
			const refused = (extra: Partial<MoveInput>, code: string, field: string) =>
				expect(move(extra)).rejects.toEqual(new RuleError(code, field));
			await refused({ batchId: null }, 'batch_required', 'batchId');
			await refused({ toDate: null }, 'move_day_required', 'toDate');
			await refused({ toDate: SATURDAY }, 'move_same_day', 'toDate');
			await refused({ date: SUNDAY, toDate: '2026-06-14' }, 'move_no_class', 'date');
			await refused({ toDate: '2026-06-08' }, 'move_day_taken', 'toDate');
			await refused({ toDate: '2026-03-29' }, 'move_batch_not_running', 'toDate');
			const holiday = await addCalendarException(database, owner, {
				date: SUNDAY,
				batchId: null,
				kind: 'holiday',
				reason: 'Festival'
			});
			await refused({}, 'move_to_holiday', 'toDate');
			await refused({ toDate: '2026-02-28' }, 'move_past_day', 'toDate');
			await removeCalendarException(database, owner, holiday.id);
			await move();
			await refused({ toDate: '2026-06-14' }, 'move_no_class', 'date');
			await refused({ date: '2026-06-08' }, 'move_day_taken', 'toDate');
			expect(await listCalendarExceptions(database.db, '2026-01-01', '2026-12-31')).toHaveLength(2);
			await expect(
				moveClass(database, instructor, { batchId, date: SATURDAY, toDate: SUNDAY, reason: null })
			).rejects.toBeInstanceOf(ForbiddenError);
		});

		describe('with people coming', () => {
			let memberId: string;
			beforeEach(async () => {
				memberId = (
					await registerMember(database, owner, {
						fullName: 'Kiran Test',
						phone: '9111111111',
						joiningDate: '2026-04-01',
						category: 'senior',
						defaultBatchId: batchId,
						family: { kind: 'none' },
						guardians: []
					})
				).id;
			});
			const mark = async (sessionId: string, date: string) =>
				(
					await applyMarks(database, owner, date, [
						{ opId: crypto.randomUUID(), sessionId, memberId, intended: 'present', baseVersion: 0 }
					])
				)[0].result;

			it('takes attendance on the new day, and then can’t be undone from either day', async () => {
				await move();
				const { session } = await openRoster(database, owner, batchId, SUNDAY);
				expect(await mark(session.id, SUNDAY)).toBe('applied');
				for (const half of await listCalendarExceptions(database.db, SATURDAY, SUNDAY)) {
					await expect(removeCalendarException(database, owner, half.id)).rejects.toEqual(
						new RuleError('move_undo_marked')
					);
				}
				expect(await on(SUNDAY)).toEqual([['special', '05:45', '06:45']]);
			});

			it('stays put once people are marked in it', async () => {
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				await mark(session.id, SATURDAY);
				await expect(move()).rejects.toEqual(new RuleError('move_already_marked', 'date'));
			});

			it('stays put once finished, even if nobody came', async () => {
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				await closeSession(database, owner, session.id);
				await expect(move()).rejects.toEqual(new RuleError('move_already_marked', 'date'));

				await move({ date: '2026-06-13', toDate: '2026-06-14' });
				const moved = await openRoster(database, owner, batchId, '2026-06-14');
				await closeSession(database, owner, moved.session.id);
				const [half] = await listCalendarExceptions(database.db, '2026-06-13', '2026-06-14');
				await expect(removeCalendarException(database, owner, half.id)).rejects.toEqual(
					new RuleError('move_undo_marked')
				);
			});

			it('forgets a tick that was undone before the move', async () => {
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				await mark(session.id, SATURDAY);
				await applyMarks(database, owner, SATURDAY, [
					{
						opId: crypto.randomUUID(),
						sessionId: session.id,
						memberId,
						intended: 'absent',
						baseVersion: 1
					}
				]);
				await move();
				const { days } = await attendanceMonth(
					database.db,
					owner,
					memberId,
					'2026-06',
					'2026-06-30'
				);
				expect(days.find((d) => d.date === SATURDAY)?.status).toBe('closed');
				const [row] = await attendanceRegister(database.db, owner, {
					from: '2026-06-01',
					to: '2026-06-30'
				});
				expect(row).toMatchObject({ present: 0, absent: 0 });
			});

			it('refuses a waiting mark for a class that has since moved', async () => {
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				// Sent by the teacher on a later day, so an owner has to check it.
				const teacher = { ...instructor, batchIds: [batchId] };
				const [sent] = await applyMarks(
					database,
					teacher,
					SATURDAY,
					[
						{
							opId: crypto.randomUUID(),
							sessionId: session.id,
							memberId,
							intended: 'present',
							baseVersion: 0
						}
					],
					SUNDAY
				);
				expect(sent.result).toBe('review');
				await move();
				const [review] = await attendanceReviews(database.db, owner);
				await expect(resolveAttendanceReview(database, owner, review.id, 'apply')).rejects.toEqual(
					new RuleError('class_cancelled')
				);
				await resolveAttendanceReview(database, owner, review.id, 'dismiss');
			});

			it('shows its latest time on a roster that was opened before', async () => {
				await move({ startTime: '08:00', endTime: '09:00' });
				await openRoster(database, owner, batchId, SUNDAY);
				const [half] = await listCalendarExceptions(database.db, SATURDAY, SUNDAY);
				await removeCalendarException(database, owner, half.id);
				await move({ startTime: '10:00', endTime: '11:00' });
				const { session } = await openRoster(database, owner, batchId, SUNDAY);
				expect(session).toMatchObject({ status: 'open', startTime: '10:00', endTime: '11:00' });
			});

			it('keeps its new day free of changes that would be ignored', async () => {
				await move();
				const add = (kind: 'special' | 'cancelled' | 'holiday') =>
					addCalendarException(database, owner, {
						date: SUNDAY,
						batchId: kind === 'holiday' ? null : batchId,
						kind,
						startTime: '10:00',
						endTime: '11:00',
						reason: null
					});
				await expect(add('special')).rejects.toEqual(new RuleError('extra_day_taken', 'date'));
				await expect(add('cancelled')).rejects.toEqual(new RuleError('class_moved_here', 'date'));
				await expect(add('holiday')).rejects.toEqual(new RuleError('class_moved_here', 'date'));
			});

			it('says no to an extra class on the day it moved away from, instead of losing it', async () => {
				await move();
				await expect(
					addCalendarException(database, owner, {
						date: SATURDAY,
						batchId,
						kind: 'special',
						startTime: '10:00',
						endTime: '11:00',
						reason: null
					})
				).rejects.toEqual(new RuleError('extra_day_taken', 'date'));
			});

			const undoneTick = async (date: string) => {
				const { session } = await openRoster(database, owner, batchId, date);
				await mark(session.id, date);
				await applyMarks(database, owner, date, [
					{
						opId: crypto.randomUUID(),
						sessionId: session.id,
						memberId,
						intended: 'absent',
						baseVersion: 1
					}
				]);
			};

			it('still checks a late mark from another phone after a move is undone', async () => {
				await undoneTick(SATURDAY);
				await move();
				const [half] = await listCalendarExceptions(database.db, SATURDAY, SUNDAY);
				await removeCalendarException(database, owner, half.id);
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				expect(session.status).toBe('open');
				// Ticked on a phone without signal, before the other phone's tick and undo.
				expect(await mark(session.id, SATURDAY)).toBe('review');
			});

			const absences = async () =>
				(await attendanceRegister(database.db, owner, { from: '2026-06-01', to: '2026-06-30' }))[0]
					.absent;

			it('can’t be undone into a month locked since', async () => {
				await undoneTick('2026-06-27');
				await move({ date: '2026-06-27', toDate: '2026-07-05' });
				await database.db.insert(periodLock).values({ month: '2026-06', lockedBy: owner.userId });
				const [half] = await listCalendarExceptions(database.db, '2026-06-27', '2026-07-05');
				await expect(removeCalendarException(database, owner, half.id)).rejects.toEqual(
					new RuleError('month_locked')
				);
				expect(await absences()).toBe(0);
			});

			it('can’t lift a holiday in a locked month, or add one', async () => {
				await undoneTick(SATURDAY);
				const holiday = await addCalendarException(database, owner, {
					date: SATURDAY,
					batchId: null,
					kind: 'holiday',
					reason: 'Festival'
				});
				await openRoster(database, owner, batchId, SATURDAY);
				expect(await absences()).toBe(0);
				await database.db.insert(periodLock).values({ month: '2026-06', lockedBy: owner.userId });
				const locked = new RuleError('month_locked');
				await expect(removeCalendarException(database, owner, holiday.id)).rejects.toEqual(locked);
				const another = {
					date: '2026-06-29',
					batchId: null,
					kind: 'holiday' as const,
					reason: null
				};
				await expect(addCalendarException(database, owner, another)).rejects.toEqual(locked);
				await openRoster(database, owner, batchId, SATURDAY);
				expect(await absences()).toBe(0);
			});

			it('does not move onto a day with another change for the batch', async () => {
				await addCalendarException(database, owner, {
					date: SUNDAY,
					batchId,
					kind: 'cancelled',
					reason: null
				});
				await expect(move()).rejects.toEqual(new RuleError('move_day_changed', 'toDate'));
			});

			it('keeps the old day free even once the timetable no longer has it', async () => {
				await move();
				await setBatchSchedule(
					database,
					owner,
					{
						batchId,
						effectiveFrom: '2026-06-02',
						weekdays: [1, 2, 3, 4, 5],
						startTime: '05:45',
						endTime: '06:45'
					},
					'2026-06-01'
				);
				await expect(
					addCalendarException(database, owner, {
						date: SATURDAY,
						batchId,
						kind: 'special',
						startTime: '10:00',
						endTime: '11:00',
						reason: null
					})
				).rejects.toEqual(new RuleError('class_moved_here', 'date'));
			});

			it('still counts missing their own finished class when one they visited moves', async () => {
				const { id: otherId } = await createBatch(database, owner, {
					...morningInput,
					name: 'Visited'
				});
				const visited = await openRoster(database, owner, otherId, SATURDAY);
				await mark(visited.session.id, SATURDAY);
				await applyMarks(database, owner, SATURDAY, [
					{
						opId: crypto.randomUUID(),
						sessionId: visited.session.id,
						memberId,
						intended: 'absent',
						baseVersion: 1
					}
				]);
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				await closeSession(database, owner, session.id);
				await move({ batchId: otherId });
				expect(await absences()).toBe(1);
			});

			it('brings back the new day’s own class when undone after the timetable gained it', async () => {
				await move();
				await undoneTick(SUNDAY);
				await setBatchSchedule(
					database,
					owner,
					{
						batchId,
						effectiveFrom: '2026-06-02',
						weekdays: [1, 2, 3, 4, 5, 6, 7],
						startTime: '05:45',
						endTime: '06:45'
					},
					'2026-06-01'
				);
				const [half] = await listCalendarExceptions(database.db, SATURDAY, SUNDAY);
				await removeCalendarException(database, owner, half.id);
				expect(await absences()).toBe(1);
			});

			it('stays off when undone on a day that has become a holiday', async () => {
				await undoneTick(SATURDAY);
				await move();
				await addCalendarException(database, owner, {
					date: SATURDAY,
					batchId: null,
					kind: 'holiday',
					reason: 'Festival'
				});
				const halves = await listCalendarExceptions(database.db, SATURDAY, SUNDAY);
				await removeCalendarException(database, owner, halves.find((h) => h.otherDate)!.id);
				expect(await absences()).toBe(0);
			});

			it('still counts missing their own class after an undone visit to one that moved', async () => {
				const { id: otherId } = await createBatch(database, owner, {
					...morningInput,
					name: 'Visited'
				});
				const visited = await openRoster(database, owner, otherId, SATURDAY);
				await mark(visited.session.id, SATURDAY);
				await applyMarks(database, owner, SATURDAY, [
					{
						opId: crypto.randomUUID(),
						sessionId: visited.session.id,
						memberId,
						intended: 'absent',
						baseVersion: 1
					}
				]);
				await move({ batchId: otherId });
				expect(await absences()).toBe(0);
				const { session } = await openRoster(database, owner, batchId, SATURDAY);
				await closeSession(database, owner, session.id);
				expect(await absences()).toBe(1);
			});

			it('asks to remove a new time first, and takes no new time once moved', async () => {
				const newTime = (date: string) =>
					addCalendarException(database, owner, {
						date,
						batchId,
						kind: 'rescheduled',
						startTime: '10:00',
						endTime: '11:00',
						reason: null
					});
				const change = await newTime(SATURDAY);
				await expect(move()).rejects.toEqual(new RuleError('move_new_time', 'date'));
				await removeCalendarException(database, owner, change.id);
				await move();
				for (const day of [SATURDAY, SUNDAY]) {
					await expect(newTime(day)).rejects.toEqual(new RuleError('class_moved_here', 'date'));
				}
			});

			it('leaves the attendance of a locked month alone', async () => {
				await undoneTick(SATURDAY);
				await database.db.insert(periodLock).values({ month: '2026-06', lockedBy: owner.userId });
				await expect(move()).rejects.toEqual(new RuleError('month_locked'));
			});

			it('does not land on attendance left by an extra class that was removed', async () => {
				const extra = await addCalendarException(database, owner, {
					date: SUNDAY,
					batchId,
					kind: 'special',
					startTime: '10:00',
					endTime: '11:00',
					reason: null
				});
				const { session } = await openRoster(database, owner, batchId, SUNDAY);
				await mark(session.id, SUNDAY);
				await removeCalendarException(database, owner, extra.id);
				await expect(move()).rejects.toEqual(new RuleError('move_day_marked', 'toDate'));
			});

			it('is either moved or marked when both happen at the same moment', async () => {
				for (const [from, to] of [
					['2026-06-06', '2026-06-07'],
					['2026-06-13', '2026-06-14'],
					['2026-06-20', '2026-06-21'],
					['2026-06-27', '2026-06-28']
				]) {
					const { session } = await openRoster(database, owner, batchId, from);
					const [marked, moved] = await Promise.all([
						mark(session.id, from),
						move({ date: from, toDate: to }).then(
							() => true,
							() => false
						)
					]);
					expect([marked, moved]).toEqual(moved ? ['rejected', true] : ['applied', false]);
				}
			});
		});
	});
});
