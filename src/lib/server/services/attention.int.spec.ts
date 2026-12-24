import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { applyMarks, closeSession, correctAttendance, openRoster } from './attendance';
import { attendanceReviews, needsAttention, resolveAttendanceReview } from './attention';
import { createMembership } from './memberships';
import { registerMember, type RegisterMemberInput } from './members';
import { seedPackages } from './packages';
import { createBatch } from './schedule';
import { ForbiddenError, RuleError } from './errors';
import { addDays } from '#lib/format.ts';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;
let batchId: string;
let base: RegisterMemberInput;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
	await seedPackages(database.db, '2026-01-01');
	batchId = (
		await createBatch(database, owner, {
			name: 'Morning',
			capacity: null,
			eligibility: 'all',
			activeFrom: '2026-01-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '05:45',
			endTime: '06:45',
			instructorUserId: null
		})
	).id;
	base = {
		fullName: 'Meera Mehta',
		phone: '9111111111',
		joiningDate: '2026-01-01',
		category: 'senior',
		defaultBatchId: batchId,
		family: { kind: 'none' },
		guardians: []
	};
});

/** Mondays to Saturdays from a date, as many as asked. */
function classDays(from: string, count: number) {
	const days: string[] = [];
	for (let d = from; days.length < count; d = addDays(d, 1)) {
		if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) days.push(d);
	}
	return days;
}

describe('needs attention', () => {
	it('lists monthly renewals due within a week', async () => {
		const { id: memberId } = await registerMember(database, owner, base);
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [memberId],
			startDate: '2026-05-05'
		});
		expect((await needsAttention(database.db, owner, '2026-05-28')).renewals).toEqual([]);
		const { renewals } = await needsAttention(database.db, owner, '2026-05-29');
		expect(renewals).toEqual([
			expect.objectContaining({ fullName: 'Meera Mehta', renewsOn: '2026-06-05' })
		]);
	});

	it('flags per-class members with no visit for 30 days', async () => {
		const { id: memberId } = await registerMember(database, owner, base);
		const { session } = await openRoster(database, owner, batchId, '2026-05-01');
		await applyMarks(database, owner, '2026-05-01', [
			{
				opId: crypto.randomUUID(),
				sessionId: session.id,
				memberId,
				intended: 'present',
				baseVersion: 0
			}
		]);
		expect((await needsAttention(database.db, owner, '2026-05-30')).inactive).toEqual([]);
		const { inactive } = await needsAttention(database.db, owner, '2026-06-01');
		expect(inactive).toEqual([expect.objectContaining({ id: memberId, lastVisit: '2026-05-01' })]);
	});

	it('flags seven scheduled absences in a row', async () => {
		const { id: memberId } = await registerMember(database, owner, base);
		const days = classDays('2026-06-01', 7);
		for (const day of days.slice(0, 6)) {
			const { session } = await openRoster(database, owner, batchId, day);
			await closeSession(database, owner, session.id);
		}
		expect((await needsAttention(database.db, owner, '2026-06-10')).absentStreak).toEqual([]);
		const { session } = await openRoster(database, owner, batchId, days[6]);
		await closeSession(database, owner, session.id);
		const { absentStreak } = await needsAttention(database.db, owner, '2026-06-10');
		expect(absentStreak).toEqual([expect.objectContaining({ id: memberId })]);
	});

	it('is for owners', async () => {
		await expect(needsAttention(database.db, instructor, '2026-06-01')).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});
});

describe('attendance review', () => {
	const date = '2026-06-01';

	async function lateMark() {
		const { id: memberId } = await registerMember(database, owner, base);
		const { session } = await openRoster(database, owner, batchId, date);
		const op = {
			opId: crypto.randomUUID(),
			sessionId: session.id,
			memberId,
			intended: 'present' as const,
			baseVersion: 0
		};
		await applyMarks(
			database,
			{ ...instructor, batchIds: [batchId] },
			date,
			[op],
			addDays(date, 1)
		);
		const [review] = await attendanceReviews(database.db, owner);
		expect(review.current).toBeNull();
		return { review, op };
	}

	it('keeps the correction and leaves the review open if attendance changed', async () => {
		const { review, op } = await lateMark();
		await correctAttendance(
			database,
			owner,
			{ memberId: op.memberId, batchId, date, status: 'absent', baseVersion: 0 },
			date
		);
		await expect(resolveAttendanceReview(database, owner, review.id, 'apply', 0)).rejects.toEqual(
			new RuleError('attendance_changed')
		);
		expect(await attendanceReviews(database.db, owner)).toMatchObject([
			{ id: review.id, current: { status: 'absent', batchName: 'Morning', version: 1 } }
		]);
	});

	it('requires a version even when nothing was marked', async () => {
		const { review } = await lateMark();
		await expect(resolveAttendanceReview(database, owner, review.id, 'apply')).rejects.toEqual(
			new RuleError('attendance_changed')
		);
		await resolveAttendanceReview(database, owner, review.id, 'apply', 0);
		expect(await attendanceReviews(database.db, owner)).toEqual([]);
	});

	it('serializes a review and a phone mark without a deadlock', async () => {
		const { review, op } = await lateMark();
		const [decision, [mark]] = await Promise.all([
			resolveAttendanceReview(database, owner, review.id, 'apply', 0).catch((e: unknown) => e),
			applyMarks(database, owner, date, [{ ...op, opId: crypto.randomUUID() }])
		]);
		if (mark.result === 'applied') expect(decision).toEqual(new RuleError('attendance_changed'));
		else {
			expect(mark.result).toBe('unchanged');
			expect(decision).toBeUndefined();
		}
		const { entries } = await openRoster(database, owner, batchId, date);
		expect(entries[0]).toMatchObject({ status: 'present', version: 1 });
	});

	it('lets an owner apply a late mark, which then counts and is billed', async () => {
		const { id: memberId } = await registerMember(database, owner, base);
		const { session } = await openRoster(database, owner, batchId, '2026-06-01');
		await closeSession(database, owner, session.id);
		// A teacher's mark after the class was closed waits for an owner.
		const teacher = { ...instructor, batchIds: [batchId] };
		await applyMarks(
			database,
			teacher,
			'2026-06-01',
			[
				{
					opId: crypto.randomUUID(),
					sessionId: session.id,
					memberId,
					intended: 'present',
					baseVersion: 1
				}
			],
			'2026-06-01'
		);
		const [review] = await attendanceReviews(database.db, owner);
		expect(review).toMatchObject({
			fullName: 'Meera Mehta',
			intended: 'present',
			detail: 'late_after_close',
			current: { status: 'absent', batchName: 'Morning', version: 1 }
		});

		await resolveAttendanceReview(
			database,
			owner,
			review.id,
			'apply',
			review.current?.version ?? 0
		);
		const after = await openRoster(database, owner, batchId, '2026-06-01');
		expect(after.entries[0].status).toBe('present');
		expect(await attendanceReviews(database.db, owner)).toEqual([]);
	});

	it('lets an owner dismiss a mark, leaving attendance as it was', async () => {
		const { id: memberId } = await registerMember(database, owner, base);
		const { session } = await openRoster(database, owner, batchId, '2026-06-01');
		await closeSession(database, owner, session.id);
		// A teacher's mark after the class was closed waits for an owner.
		const teacher = { ...instructor, batchIds: [batchId] };
		await applyMarks(
			database,
			teacher,
			'2026-06-01',
			[
				{
					opId: crypto.randomUUID(),
					sessionId: session.id,
					memberId,
					intended: 'present',
					baseVersion: 1
				}
			],
			'2026-06-01'
		);
		const [review] = await attendanceReviews(database.db, owner);
		await resolveAttendanceReview(database, owner, review.id, 'dismiss');
		const after = await openRoster(database, owner, batchId, '2026-06-01');
		expect(after.entries[0].status).toBe('absent');
	});
});
