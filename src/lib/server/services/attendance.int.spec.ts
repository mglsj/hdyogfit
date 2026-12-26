import { beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { attendance, charge, classSession, packagePrice, renewalReview } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { countRounds } from '../testing/rounds';
import {
	applyMarks,
	assertQueueUser,
	attendanceMonth,
	classesWithMarking,
	closeSession,
	correctAttendance,
	findVisitors,
	markingOn,
	openRoster,
	pastRoster,
	type MarkOp
} from './attendance';
import { lockMonth } from './finance';
import { openRenewalReviews, resolveRenewal, visitsWithoutPlan } from './billing';
import { createMembership, endMembership, membershipsOf } from './memberships';
import { registerMember, setMemberStatus, type RegisterMemberInput } from './members';
import { seedPackages } from './packages';
import {
	addCalendarException,
	createBatch,
	lockTimetable,
	removeCalendarException
} from './schedule';
import { ForbiddenError, RuleError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;
let morningId: string;
let eveningId: string;
let parentId: string;
let childId: string;

// A Monday and the Tuesday after it.
const MONDAY = '2026-06-01';
const TUESDAY = '2026-06-02';

const batch = (
	name: string,
	startTime: string,
	endTime: string,
	instructorUserId: string | null
) => ({
	name,
	capacity: null,
	eligibility: 'all' as const,
	activeFrom: '2026-04-01',
	weekdays: [1, 2, 3, 4, 5, 6],
	startTime,
	endTime,
	instructorUserId
});

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
	await seedPackages(database.db, '2026-04-01');
	morningId = (await createBatch(database, owner, batch('Morning', '05:45', '06:45', null))).id;
	eveningId = (
		await createBatch(database, owner, batch('Evening', '17:00', '18:00', instructor.userId))
	).id;
	instructor = { ...instructor, batchIds: [eveningId] };
	const base: RegisterMemberInput = {
		fullName: 'Meera Mehta',
		phone: '9111111111',
		joiningDate: '2026-04-01',
		category: 'senior',
		defaultBatchId: morningId,
		family: { kind: 'none' },
		guardians: []
	};
	parentId = (await registerMember(database, owner, base)).id;
	childId = (
		await registerMember(database, owner, {
			...base,
			fullName: 'Arjun Mehta',
			category: 'junior',
			phone: null,
			defaultBatchId: eveningId,
			guardians: [{ guardianMemberId: parentId, relation: 'mother' }]
		})
	).id;
});

const mark = (
	sessionId: string,
	memberId: string,
	intended: 'present' | 'absent' = 'present',
	baseVersion = 0
): MarkOp => ({ opId: crypto.randomUUID(), sessionId, memberId, intended, baseVersion });

async function dayCharges(memberId: string, date: string) {
	const [m] = await membershipsOf(database.db, memberId);
	const rows = await database.db
		.select()
		.from(charge)
		.where(and(eq(charge.membershipId, m.id), eq(charge.date, date)));
	return rows.map((r) => r.amountPaise);
}

async function perClassPlan(memberId: string, packageId: string) {
	await createMembership(database, owner, {
		kind: 'per_class',
		packageId,
		memberIds: [memberId],
		startDate: '2026-04-01'
	});
}

describe('roster', () => {
	beforeEach(async () => {
		await perClassPlan(parentId, 'senior');
		await perClassPlan(childId, 'junior');
	});

	it('rejects the second mark when a holiday is declared after the first commit', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		let first = true;
		const upload: typeof database = {
			...database,
			async transaction(fn) {
				const result = await database.transaction(fn);
				if (first) {
					first = false;
					await addCalendarException(database, owner, {
						date: MONDAY,
						batchId: null,
						kind: 'holiday',
						reason: 'Festival'
					});
				}
				return result;
			}
		};
		expect(
			await applyMarks(upload, owner, MONDAY, [
				mark(session.id, parentId),
				mark(session.id, childId)
			])
		).toMatchObject([
			{ result: 'applied' },
			{ result: 'rejected', detail: 'class_cancelled', status: null }
		]);
		expect(await database.db.select().from(charge).where(eq(charge.date, MONDAY))).toHaveLength(1);
	});

	it('keeps a class finished when it is opened at that moment with a new time', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await addCalendarException(database, owner, {
			date: MONDAY,
			batchId: morningId,
			kind: 'rescheduled',
			startTime: '07:00',
			endTime: '08:00',
			reason: null
		});
		// Not brought up to date with that yet, as classes opened by earlier versions can be.
		await database.db
			.update(classSession)
			.set({ startTime: '05:45', endTime: '06:45' })
			.where(eq(classSession.id, session.id));
		let opening: ReturnType<typeof openRoster>;
		await database.transaction(async (tx) => {
			await tx
				.update(classSession)
				.set({ status: 'closed' })
				.where(eq(classSession.id, session.id));
			// Reads the class as still open, then has to wait for this change to be saved.
			opening = openRoster(database, owner, morningId, MONDAY);
			await new Promise((done) => setTimeout(done, 500));
		});
		expect((await opening!).session.status).toBe('closed');
	});

	it('returns each successive version in one upload', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const results = await applyMarks(database, owner, MONDAY, [
			mark(session.id, parentId),
			mark(session.id, childId),
			mark(session.id, parentId, 'absent', 1)
		]);
		expect(results).toMatchObject([
			{ result: 'applied', status: 'present', version: 1 },
			{ result: 'applied', status: 'present', version: 1 },
			{ result: 'applied', status: 'absent', version: 2 }
		]);
	});

	it('lists a batch’s members for a day and records one mark', async () => {
		const roster = await openRoster(database, owner, morningId, MONDAY);
		expect(roster.entries.map((e) => e.fullName)).toEqual(['Meera Mehta']);

		const [result] = await applyMarks(database, owner, MONDAY, [mark(roster.session.id, parentId)]);
		expect(result).toMatchObject({ result: 'applied', version: 1 });
		const after = await openRoster(database, owner, morningId, MONDAY);
		expect(after.entries[0]).toMatchObject({ status: 'present', here: true, version: 1 });
	});

	it('sends a queued undo to review after another phone corrected the mark twice', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const op = mark(session.id, parentId);
		const [first] = await applyMarks(database, owner, MONDAY, [op]);
		expect(first).toMatchObject({ result: 'applied', version: 1, followUp: 1 });
		await applyMarks(database, owner, MONDAY, [
			mark(session.id, parentId, 'absent', 1),
			mark(session.id, parentId, 'present', 2)
		]);

		const [retry] = await applyMarks(database, owner, MONDAY, [op]);
		expect(retry).toMatchObject({ result: 'applied', status: 'present', version: 3, followUp: 1 });
		const [undo] = await applyMarks(database, owner, MONDAY, [
			mark(session.id, parentId, 'absent', retry.followUp ?? retry.version)
		]);
		expect(undo).toMatchObject({ result: 'review', status: 'present', version: 3, followUp: 1 });
		const { entries } = await openRoster(database, owner, morningId, MONDAY);
		expect(entries[0]).toMatchObject({ status: 'present', version: 3 });
	});

	it('applies a queued undo after a retry when nothing changed', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const op = mark(session.id, parentId);
		await applyMarks(database, owner, MONDAY, [op]);
		const [retry] = await applyMarks(database, owner, MONDAY, [op]);
		expect(retry.followUp).toBe(1);
		const [undo] = await applyMarks(database, owner, MONDAY, [
			mark(session.id, parentId, 'absent', retry.followUp ?? retry.version)
		]);
		expect(undo).toMatchObject({ result: 'applied', status: 'absent', version: 2, followUp: 2 });
	});

	it('keeps the original base on retries of marks that wrote nothing', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		const ops = [mark(session.id, parentId), mark(session.id, parentId, 'absent')];
		const first = await applyMarks(database, owner, MONDAY, ops);
		expect(first).toMatchObject([
			{ result: 'unchanged', followUp: 0 },
			{ result: 'review', followUp: 0 }
		]);
		expect(await applyMarks(database, owner, MONDAY, ops)).toMatchObject([
			{ result: 'unchanged', version: 1, followUp: 0 },
			{ result: 'review', version: 1, followUp: 0 }
		]);
		const rejected = mark(session.id, parentId);
		await applyMarks(database, instructor, MONDAY, [rejected], MONDAY);
		expect(await applyMarks(database, instructor, MONDAY, [rejected], MONDAY)).toMatchObject([
			{ result: 'rejected', version: 0, followUp: 0 }
		]);
	});

	it('returns the corrected session when retrying a morning mark', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		const op = mark(morning.session.id, parentId);
		await applyMarks(database, owner, MONDAY, [op]);
		await correctAttendance(
			database,
			owner,
			{ memberId: parentId, date: MONDAY, batchId: eveningId, status: 'present', baseVersion: 1 },
			TUESDAY
		);
		expect(await applyMarks(database, owner, MONDAY, [op])).toMatchObject([
			{ result: 'applied', sessionId: evening.session.id, status: 'present', version: 2 }
		]);
	});

	it('answers a retried mark with the first result instead of repeating it', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const op = mark(session.id, parentId);
		const [first] = await applyMarks(database, owner, MONDAY, [op]);
		const [retry] = await applyMarks(database, owner, MONDAY, [op]);
		expect(retry).toEqual(first);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000]);
	});

	it('keeps exactly one mark and one charge when two devices mark the same person', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const [a] = await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		const [b] = await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		expect(a.result).toBe('applied');
		expect(b.result).toBe('unchanged');
		const rows = await database.db
			.select()
			.from(attendance)
			.where(eq(attendance.memberId, parentId));
		expect(rows).toHaveLength(1);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000]);
	});

	it('keeps one mark and one charge when two devices send at the same instant', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const results = await Promise.all([
			applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]),
			applyMarks(database, owner, MONDAY, [mark(session.id, parentId)])
		]);
		expect(
			results
				.flat()
				.map((r) => r.result)
				.sort()
		).toEqual(['applied', 'unchanged']);
		const rows = await database.db
			.select()
			.from(attendance)
			.where(eq(attendance.memberId, parentId));
		expect(rows).toHaveLength(1);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000]);
	});

	it('sends contradictory marks from another device to review instead of overwriting', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		// A second phone, still showing nobody marked, tries to undo.
		const [stale] = await applyMarks(database, owner, MONDAY, [
			mark(session.id, parentId, 'absent', 0)
		]);
		expect(stale.result).toBe('review');
		const after = await openRoster(database, owner, morningId, MONDAY);
		expect(after.entries[0].status).toBe('present');
	});

	it('allows one attendance per member per day across batches', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(morning.session.id, parentId)]);
		const [second] = await applyMarks(database, owner, MONDAY, [
			mark(evening.session.id, parentId, 'present', 1)
		]);
		expect(second.result).toBe('review');
	});

	it('lets a member from another batch attend, and never marks them absent at home', async () => {
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, parentId)]);

		const morning = await openRoster(database, owner, morningId, MONDAY);
		expect(morning.entries[0]).toMatchObject({
			status: 'present',
			here: false,
			elsewhere: 'Evening'
		});
		await closeSession(database, owner, morning.session.id);
		const rows = await database.db
			.select()
			.from(attendance)
			.where(eq(attendance.memberId, parentId));
		expect(rows.map((r) => r.status)).toEqual(['present']);
	});

	it('marks everyone left unmarked as absent when the class is closed', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await closeSession(database, owner, session.id);
		const after = await openRoster(database, owner, morningId, MONDAY);
		expect(after.session.status).toBe('closed');
		expect(after.entries[0].status).toBe('absent');
	});

	it('sends a teacher’s marks that arrive after the class was closed to review', async () => {
		const { session } = await openRoster(database, instructor, eveningId, MONDAY);
		await closeSession(database, instructor, session.id, MONDAY);
		const [late] = await applyMarks(
			database,
			instructor,
			MONDAY,
			[mark(session.id, childId, 'present', 1)],
			MONDAY
		);
		expect(late.result).toBe('review');
	});

	it('lets an owner correct a class they saw was closed straight away', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await closeSession(database, owner, session.id, MONDAY);
		const [fixed] = await applyMarks(
			database,
			owner,
			MONDAY,
			[{ ...mark(session.id, parentId, 'present', 1), correction: true }],
			TUESDAY
		);
		expect(fixed).toMatchObject({ result: 'applied', status: 'present', version: 2 });
	});

	it('keeps an owner’s mark queued before the class was closed for review', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const [first] = await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		await closeSession(database, owner, session.id, MONDAY);
		// An undo made offline while the class was still open, sent after it closed.
		const [late] = await applyMarks(
			database,
			owner,
			MONDAY,
			[mark(session.id, parentId, 'absent', first.version)],
			MONDAY
		);
		expect(late).toMatchObject({ result: 'review', status: 'present' });
	});

	it('leaves people who had not joined yet off an earlier day’s class', async () => {
		const late = await registerMember(database, owner, {
			fullName: 'Late Joiner',
			phone: '9222222222',
			joiningDate: TUESDAY,
			category: 'senior',
			defaultBatchId: morningId,
			family: { kind: 'none' },
			guardians: []
		});
		const { session, entries } = await openRoster(database, owner, morningId, MONDAY);
		expect(entries.map((e) => e.fullName)).toEqual(['Meera Mehta']);
		await closeSession(database, owner, session.id, TUESDAY);
		const marks = await database.db
			.select()
			.from(attendance)
			.where(eq(attendance.memberId, late.id));
		expect(marks).toEqual([]);
	});

	it('lets an instructor take only their own batch, even on a retry', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		await expect(openRoster(database, instructor, morningId, MONDAY)).rejects.toBeInstanceOf(
			ForbiddenError
		);
		const [result] = await applyMarks(database, instructor, MONDAY, [
			mark(morning.session.id, parentId)
		]);
		expect(result.result).toBe('rejected');
	});

	it('rejects a mark sent for a different day than its class', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		const [result] = await applyMarks(database, owner, TUESDAY, [mark(session.id, parentId)]);
		expect(result.result).toBe('rejected');
	});

	it('refuses a roster on a day the batch has no class', async () => {
		await expect(openRoster(database, owner, morningId, '2026-06-07')).rejects.toEqual(
			new RuleError('no_class')
		);
	});
});

describe('day rates', () => {
	beforeEach(async () => {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-04-01'
		});
	});

	it('leaves ₹20 due when the child joins after the parent paid ₹50', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(morning.session.id, parentId)]);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000]);
		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId)]);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000, 2000]);
	});

	it('bills a pair once when both arrive at the same instant', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await Promise.all([
			applyMarks(database, owner, MONDAY, [mark(morning.session.id, parentId)]),
			applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId)])
		]);
		const total = (await dayCharges(parentId, MONDAY)).reduce((a, b) => a + b, 0);
		expect(total).toBe(7000);
	});

	it('reverses the difference when the child’s attendance is undone', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [
			mark(morning.session.id, parentId),
			mark(evening.session.id, childId)
		]);
		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId, 'absent', 1)]);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000, 2000, -2000]);
	});
});

describe('renewal review', () => {
	let membershipId: string;

	beforeEach(async () => {
		membershipId = (
			await createMembership(database, owner, {
				kind: 'monthly',
				packageId: 'senior',
				memberIds: [parentId],
				startDate: '2026-04-15'
			})
		).id;
	});

	async function attendAfterExpiry() {
		// Paid 15 April – 15 May; comes again on 1 June.
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		return (await openRenewalReviews(database.db, owner))[0];
	}

	it('opens a class again with one round of questions, visitors and renewals included', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, childId)]);

		let roster!: Awaited<ReturnType<typeof openRoster>>;
		const rounds = await countRounds(async () => {
			roster = await openRoster(database, owner, morningId, MONDAY);
		});
		expect(rounds).toBe(1);
		expect(roster.session.id).toBe(session.id);
		expect(roster.entries).toMatchObject([
			{ memberId: childId, visitor: true, status: 'present', here: true, renewal: 'no_plan' },
			{ memberId: parentId, visitor: false, status: null, here: false, renewal: 'expired' }
		]);

		// Paid until 15 May, so a week before that it is about to run out.
		const earlier = await openRoster(database, owner, morningId, '2026-05-11');
		expect(earlier.entries).toMatchObject([{ memberId: parentId, renewal: 'soon' }]);
	});

	it('keeps attendance after expiry and asks an owner what to do, without creating debt', async () => {
		const review = await attendAfterExpiry();
		expect(review).toMatchObject({ memberId: parentId, date: MONDAY, membershipId });
		const charges = await database.db
			.select()
			.from(charge)
			.where(eq(charge.membershipId, membershipId));
		expect(charges.map((c) => c.kind)).toEqual(['month']);
	});

	it('renews from expiry when the visit falls in the next month', async () => {
		const { session } = await openRoster(database, owner, morningId, '2026-05-20');
		await applyMarks(database, owner, '2026-05-20', [mark(session.id, parentId)]);
		const [review] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, review.id, { decision: 'renew_from_expiry' });
		const [m] = await membershipsOf(database.db, parentId);
		expect(m.periods.map((p) => [p.from, p.to])).toEqual([
			['2026-04-15', '2026-05-15'],
			['2026-05-15', '2026-06-15']
		]);
		expect(await openRenewalReviews(database.db, owner)).toEqual([]);
	});

	it('restarts from the visit, setting a new renewal day', async () => {
		const review = await attendAfterExpiry();
		await resolveRenewal(database, owner, review.id, { decision: 'restart' });
		const [m] = await membershipsOf(database.db, parentId);
		expect(m.anchorDate).toBe(MONDAY);
		expect(m.periods.at(-1)).toMatchObject({ from: MONDAY, to: '2026-07-01' });
	});

	it('can charge the single visit, or waive it with a reason', async () => {
		const review = await attendAfterExpiry();
		await expect(resolveRenewal(database, owner, review.id, { decision: 'waive' })).rejects.toEqual(
			new RuleError('reason_required', 'reason')
		);
		await resolveRenewal(database, owner, review.id, { decision: 'charge_once' });
		const visits = await database.db
			.select()
			.from(charge)
			.where(and(eq(charge.membershipId, membershipId), eq(charge.kind, 'visit')));
		expect(visits.map((v) => v.amountPaise)).toEqual([5000]);
	});

	it('does not let an instructor renew, even by retrying', async () => {
		const review = await attendAfterExpiry();
		await expect(
			resolveRenewal(database, instructor, review.id, { decision: 'renew_from_expiry' })
		).rejects.toBeInstanceOf(ForbiddenError);
		const [still] = await database.db
			.select()
			.from(renewalReview)
			.where(eq(renewalReview.id, review.id));
		expect(still.status).toBe('open');
	});

	it('withdraws the question when the visit is undone', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId, 'absent', 1)]);
		expect(await openRenewalReviews(database.db, owner)).toEqual([]);
	});
});

describe('safety checks on queued marks', () => {
	it('refuses a different account but accepts the same account and older phones', () => {
		expect(() => assertQueueUser(owner, instructor.userId)).toThrow(
			expect.objectContaining({ status: 409 })
		);
		expect(() => assertQueueUser(owner, owner.userId)).not.toThrow();
		expect(() => assertQueueUser(owner)).not.toThrow();
	});

	it('never lets an undo in one class clear attendance from another', async () => {
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, parentId)]);
		const [undo] = await applyMarks(database, owner, MONDAY, [
			mark(morning.session.id, parentId, 'absent', 1)
		]);
		expect(undo).toMatchObject({ result: 'review', detail: 'present_in_another_class' });
		const after = await openRoster(database, owner, eveningId, MONDAY);
		expect(after.entries.find((e) => e.memberId === parentId)?.status).toBe('present');
	});

	it('sends a teacher’s marks that arrive on a later day to the owner', async () => {
		const { session } = await openRoster(database, instructor, eveningId, MONDAY);
		const [late] = await applyMarks(
			database,
			instructor,
			MONDAY,
			[mark(session.id, childId)],
			TUESDAY
		);
		expect(late).toMatchObject({ result: 'review', detail: 'late_sync' });
		await expect(closeSession(database, instructor, session.id, TUESDAY)).rejects.toEqual(
			new RuleError('class_not_today')
		);
		const [onTime] = await applyMarks(
			database,
			instructor,
			MONDAY,
			[mark(session.id, childId)],
			MONDAY
		);
		expect(onTime.result).toBe('applied');
	});

	it('follows a holiday declared after the roster was opened', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await addCalendarException(database, owner, {
			date: MONDAY,
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		const [result] = await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		expect(result).toMatchObject({ result: 'rejected', detail: 'class_cancelled' });
		await expect(closeSession(database, owner, session.id)).rejects.toEqual(
			new RuleError('class_not_open')
		);
		expect((await openRoster(database, owner, morningId, MONDAY)).session.status).toBe('cancelled');
	});

	it('asks the owner about people who may no longer join the class', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await setMemberStatus(database, owner, parentId, 'inactive');
		const [inactive] = await applyMarks(
			database,
			owner,
			MONDAY,
			[mark(session.id, parentId)],
			MONDAY
		);
		expect(inactive).toMatchObject({ result: 'review', detail: 'not_eligible' });

		const kidsId = (
			await createBatch(database, owner, {
				...batch('Kids', '16:00', '16:45', null),
				eligibility: 'junior'
			})
		).id;
		const kids = await openRoster(database, owner, kidsId, MONDAY);
		const neighbour = await registerMember(database, owner, {
			fullName: 'Neighbour Nair',
			phone: '9222222222',
			joiningDate: '2026-04-01',
			category: 'senior',
			defaultBatchId: morningId,
			family: { kind: 'none' },
			guardians: []
		});
		const [adult] = await applyMarks(database, owner, MONDAY, [
			mark(kids.session.id, neighbour.id)
		]);
		expect(adult).toMatchObject({ result: 'review', detail: 'not_eligible' });
	});

	it('answers every mark even when one of them fails, and lets the failed one retry', async () => {
		await perClassPlan(childId, 'junior');
		const morning = await openRoster(database, owner, morningId, MONDAY);
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		await database.db.delete(packagePrice).where(eq(packagePrice.packageId, 'junior'));
		const child = mark(evening.session.id, childId);
		const results = await applyMarks(database, owner, MONDAY, [
			child,
			mark(morning.session.id, parentId)
		]);
		expect(results.map((r) => r.result)).toEqual(['failed', 'applied']);

		await seedPackages(database.db, '2026-04-01');
		const [retry] = await applyMarks(database, owner, MONDAY, [child]);
		expect(retry.result).toBe('applied');
	});

	it('shows staff when a monthly membership renews within a week', async () => {
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-05-05'
		});
		const { entries } = await openRoster(database, owner, morningId, MONDAY);
		expect(entries.find((e) => e.memberId === parentId)?.renewal).toBe('soon');
	});
});

describe('visits no plan covers', () => {
	it('asks for a plan after the last one ended, and before the next one begins', async () => {
		const { id } = await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-04-01'
		});
		await endMembership(database, owner, id, MONDAY);
		await createMembership(database, owner, {
			kind: 'monthly',
			packageId: 'senior',
			memberIds: [parentId],
			startDate: '2026-07-01'
		});
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		expect(await visitsWithoutPlan(database.db, owner)).toMatchObject([
			{ memberId: parentId, dates: [MONDAY] }
		]);
		expect(await membershipsOf(database.db, parentId)).toHaveLength(2);
	});
});

describe('renewal review corrections', () => {
	let membershipId: string;
	beforeEach(async () => {
		membershipId = (
			await createMembership(database, owner, {
				kind: 'monthly',
				packageId: 'senior',
				memberIds: [parentId],
				startDate: '2026-04-15'
			})
		).id;
	});

	async function visit(date: string) {
		const { session } = await openRoster(database, owner, morningId, date);
		await applyMarks(database, owner, date, [mark(session.id, parentId)]);
		return session;
	}

	it('takes back a one-class charge when that visit is undone', async () => {
		const session = await visit(MONDAY);
		const [review] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, review.id, { decision: 'charge_once' });
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId, 'absent', 1)]);
		const visits = await database.db
			.select()
			.from(charge)
			.where(and(eq(charge.membershipId, membershipId), eq(charge.kind, 'visit')));
		expect(visits.map((v) => v.amountPaise)).toEqual([5000, -5000]);
	});

	it('keeps both renewal days when answering the later restart first', async () => {
		for (const date of ['2026-05-18', '2026-06-18', '2026-08-10', '2026-09-10']) {
			await visit(date);
		}
		const [may, june, august, september] = await openRenewalReviews(database.db, owner);
		await resolveRenewal(database, owner, august.id, { decision: 'restart' });
		await resolveRenewal(database, owner, may.id, { decision: 'restart' });
		await resolveRenewal(database, owner, june.id, { decision: 'renew_from_expiry' });
		await resolveRenewal(database, owner, september.id, { decision: 'renew_from_expiry' });
		const [plan] = await membershipsOf(database.db, parentId);
		expect(plan.anchorDate).toBe('2026-08-10');
		expect(plan.periods.map((p) => p.to)).toEqual([
			'2026-05-15',
			'2026-06-18',
			'2026-07-18',
			'2026-09-10',
			'2026-10-10'
		]);
	});

	it('never adds a month that overlaps one already paid', async () => {
		await visit('2026-05-18');
		await visit(MONDAY);
		const reviews = await openRenewalReviews(database.db, owner);
		const later = reviews.find((r) => r.date === MONDAY)!;
		const earlier = reviews.find((r) => r.date === '2026-05-18')!;
		await resolveRenewal(database, owner, later.id, { decision: 'restart' });
		await expect(
			resolveRenewal(database, owner, earlier.id, { decision: 'restart' })
		).rejects.toEqual(new RuleError('overlaps_paid_month', 'decision'));
		// Renewing from the old date would run into June, which is already paid.
		await expect(
			resolveRenewal(database, owner, earlier.id, { decision: 'renew_from_expiry' })
		).rejects.toEqual(new RuleError('overlaps_paid_month', 'decision'));
		await resolveRenewal(database, owner, earlier.id, { decision: 'charge_once' });
		const [m] = await membershipsOf(database.db, parentId);
		expect(m.periods.map((p) => [p.from, p.to])).toEqual([
			['2026-04-15', '2026-05-15'],
			[MONDAY, '2026-07-01']
		]);
	});
});

describe('past classes, to look at only', () => {
	it('shows a teacher who came to their batch, and creates nothing by looking', async () => {
		const before = await pastRoster(database.db, instructor, eveningId, MONDAY, TUESDAY);
		expect(before).toMatchObject({ batchName: 'Evening', finished: false, marks: [] });
		expect(await database.db.select().from(classSession)).toEqual([]);

		const { session } = await openRoster(database, owner, eveningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)]);
		await closeSession(database, owner, session.id, MONDAY);
		const after = await pastRoster(database.db, instructor, eveningId, MONDAY, TUESDAY);
		expect(after.finished).toBe(true);
		expect(after.marks).toEqual([
			{ memberId: childId, fullName: 'Arjun Mehta', status: 'absent' },
			{ memberId: parentId, fullName: 'Meera Mehta', status: 'present' }
		]);
	});

	it('says when the class was cancelled, or there was none', async () => {
		await addCalendarException(database, owner, {
			date: MONDAY,
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		expect(await pastRoster(database.db, instructor, eveningId, MONDAY, TUESDAY)).toMatchObject({
			cancelled: true,
			marks: []
		});
		await expect(
			pastRoster(database.db, instructor, eveningId, '2026-05-31', TUESDAY)
		).rejects.toEqual(new RuleError('no_class'));
	});

	it('still lists a finished class after a holiday is added', async () => {
		const { session } = await openRoster(database, owner, eveningId, MONDAY);
		await closeSession(database, owner, session.id, MONDAY);
		await addCalendarException(database, owner, {
			date: MONDAY,
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		expect(await classesWithMarking(database.db, MONDAY)).toMatchObject([
			{ batchName: 'Morning', status: 'cancelled', reason: 'Festival' },
			{ batchName: 'Evening', status: 'scheduled', reason: null, marking: { finished: true } }
		]);
		expect(await pastRoster(database.db, instructor, eveningId, MONDAY, TUESDAY)).toMatchObject({
			cancelled: false,
			finished: true
		});
	});

	it('keeps a finished special class that was later removed from the calendar', async () => {
		const SUNDAY = '2026-05-31';
		const special = await addCalendarException(database, owner, {
			date: SUNDAY,
			batchId: eveningId,
			kind: 'special',
			startTime: '10:00',
			endTime: '11:00',
			reason: null
		});
		const { session } = await openRoster(database, owner, eveningId, SUNDAY);
		await closeSession(database, owner, session.id, SUNDAY);
		await removeCalendarException(database, owner, special.id);
		expect(await classesWithMarking(database.db, SUNDAY)).toMatchObject([
			{ batchName: 'Evening', status: 'scheduled', marking: { finished: true, marked: 1 } }
		]);
		expect(
			(await pastRoster(database.db, instructor, eveningId, SUNDAY, TUESDAY)).marks
		).toHaveLength(1);
		// Owners can still open it to correct it.
		expect((await openRoster(database, owner, eveningId, SUNDAY)).session.id).toBe(session.id);
	});

	it('keeps a finished class’s own times when a change of time is undone', async () => {
		const later = await addCalendarException(database, owner, {
			date: MONDAY,
			batchId: eveningId,
			kind: 'rescheduled',
			startTime: '19:00',
			endTime: '20:00',
			reason: null
		});
		const { session } = await openRoster(database, owner, eveningId, MONDAY);
		await closeSession(database, owner, session.id, MONDAY);
		await removeCalendarException(database, owner, later.id);
		const evening = (await classesWithMarking(database.db, MONDAY)).find(
			(c) => c.batchId === eveningId
		)!;
		expect([evening.startTime.slice(0, 5), evening.endTime.slice(0, 5)]).toEqual([
			'19:00',
			'20:00'
		]);
	});

	it('shows a class that was moved here and back as cancelled', async () => {
		const SUNDAY = '2026-05-31';
		const special = await addCalendarException(database, owner, {
			date: SUNDAY,
			batchId: eveningId,
			kind: 'special',
			startTime: '10:00',
			endTime: '11:00',
			reason: null
		});
		await openRoster(database, owner, eveningId, SUNDAY);
		await removeCalendarException(database, owner, special.id);
		expect(await pastRoster(database.db, instructor, eveningId, SUNDAY, TUESDAY)).toMatchObject({
			cancelled: true,
			finished: false
		});
	});

	it('refuses other batches, families and days to come', async () => {
		await expect(
			pastRoster(database.db, instructor, morningId, MONDAY, TUESDAY)
		).rejects.toBeInstanceOf(ForbiddenError);
		await expect(
			pastRoster(
				database.db,
				{ ...instructor, role: 'client', memberIds: [childId] },
				eveningId,
				MONDAY,
				TUESDAY
			)
		).rejects.toBeInstanceOf(ForbiddenError);
		await expect(pastRoster(database.db, instructor, eveningId, TUESDAY, MONDAY)).rejects.toEqual(
			new RuleError('future_day', 'date')
		);
	});
});

describe('attendance calendar', () => {
	const dayOf = async (actor: Actor, memberId: string, date: string) =>
		(await attendanceMonth(database.db, actor, memberId, date.slice(0, 7), TUESDAY)).days.find(
			(d) => d.date === date
		)!;

	it('shows each day of the month: came, missed, closed, no class or still to come', async () => {
		const monday = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(monday.session.id, parentId)]);
		await addCalendarException(database, owner, {
			date: '2026-06-03',
			batchId: null,
			kind: 'holiday',
			reason: 'Festival'
		});
		const saturday = await openRoster(database, owner, morningId, '2026-05-30');
		await closeSession(database, owner, saturday.session.id, '2026-05-30');

		const month = await attendanceMonth(database.db, owner, parentId, '2026-06', TUESDAY);
		expect(month.days).toHaveLength(30);
		expect(month).toMatchObject({ fullName: 'Meera Mehta', present: 1, absent: 0, locked: false });
		const status = (date: string) => month.days.find((d) => d.date === date)!.status;
		expect(status(MONDAY)).toBe('present');
		expect(month.days.find((d) => d.date === MONDAY)!.batchName).toBe('Morning');
		expect(status(TUESDAY)).toBe('expected');
		expect(status('2026-06-03')).toBe('closed');
		expect(status('2026-06-07')).toBe('none'); // Sunday: no class
		expect((await dayOf(owner, parentId, '2026-05-30')).status).toBe('absent');
	});

	it('offers an owner the classes a person could have joined that day', async () => {
		const day = await dayOf(owner, parentId, MONDAY);
		expect(day.classes.map((c) => c.batchName)).toEqual(['Morning', 'Evening']);
	});

	it('shows families the people granted to them, and teachers their own batches', async () => {
		const parent: Actor = { ...owner, role: 'client', memberIds: [childId] };
		const month = await attendanceMonth(database.db, parent, childId, '2026-06', TUESDAY);
		expect(month.fullName).toBe('Arjun Mehta');
		expect(month.days[0].classes).toEqual([]);
		await expect(
			attendanceMonth(database.db, parent, parentId, '2026-06', TUESDAY)
		).rejects.toBeInstanceOf(ForbiddenError);
		const pupil = await attendanceMonth(database.db, instructor, childId, '2026-06', TUESDAY);
		expect(pupil.fullName).toBe('Arjun Mehta');
		// Nothing to choose from: only owners change a past day.
		expect(pupil.days.every((d) => d.classes.length === 0)).toBe(true);
		await expect(
			attendanceMonth(database.db, instructor, parentId, '2026-06', TUESDAY)
		).rejects.toBeInstanceOf(ForbiddenError);
	});

	it('lets an owner mark a past day, even after the class was closed', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await closeSession(database, owner, session.id, MONDAY);
		const input = { memberId: parentId, date: MONDAY, batchId: morningId };
		const before = await dayOf(owner, parentId, MONDAY);
		expect(before).toMatchObject({ status: 'absent', version: 1 });
		await correctAttendance(
			database,
			owner,
			{ ...input, status: 'present', baseVersion: 1 },
			TUESDAY
		);
		const after = await dayOf(owner, parentId, MONDAY);
		expect(after).toMatchObject({ status: 'present', version: 2 });
		await correctAttendance(
			database,
			owner,
			{ ...input, status: 'absent', baseVersion: 2 },
			TUESDAY
		);
		expect((await dayOf(owner, parentId, MONDAY)).status).toBe('absent');
	});

	it('refuses a correction made on a day someone else just changed', async () => {
		const input = { memberId: parentId, date: MONDAY, batchId: morningId };
		await correctAttendance(
			database,
			owner,
			{ ...input, status: 'present', baseVersion: 0 },
			TUESDAY
		);
		// A second owner still looking at the day as it was before.
		await expect(
			correctAttendance(database, owner, { ...input, status: 'absent', baseVersion: 0 }, TUESDAY)
		).rejects.toEqual(new RuleError('changed_elsewhere'));
		// Choosing what is already recorded is fine.
		await correctAttendance(
			database,
			owner,
			{ ...input, status: 'present', baseVersion: 0 },
			TUESDAY
		);
		expect((await dayOf(owner, parentId, MONDAY)).status).toBe('present');
	});

	it('moves a day’s attendance to the class the person really came to', async () => {
		const input = { memberId: parentId, date: MONDAY, status: 'present' as const };
		await correctAttendance(
			database,
			owner,
			{ ...input, batchId: morningId, baseVersion: 0 },
			TUESDAY
		);
		await correctAttendance(
			database,
			owner,
			{ ...input, batchId: eveningId, baseVersion: 1 },
			TUESDAY
		);
		const rows = await database.db
			.select()
			.from(attendance)
			.where(and(eq(attendance.memberId, parentId), eq(attendance.date, MONDAY)));
		expect(rows).toHaveLength(1);
		expect((await dayOf(owner, parentId, MONDAY)).batchName).toBe('Evening');
	});

	it('takes back a per-class charge when an owner corrects a visit to missed', async () => {
		await createMembership(database, owner, {
			kind: 'per_class',
			packageId: 'parent_child',
			memberIds: [parentId, childId],
			startDate: '2026-04-01'
		});
		const input = { memberId: parentId, date: MONDAY, batchId: morningId };
		await correctAttendance(
			database,
			owner,
			{ ...input, status: 'present', baseVersion: 0 },
			TUESDAY
		);
		expect(await dayCharges(parentId, MONDAY)).toEqual([5000]);
		await correctAttendance(
			database,
			owner,
			{ ...input, status: 'absent', baseVersion: 1 },
			TUESDAY
		);
		expect((await dayCharges(parentId, MONDAY)).reduce((a, b) => a + b, 0)).toBe(0);
	});

	it('refuses days before someone joined, and offers no classes on them', async () => {
		const early = {
			memberId: parentId,
			batchId: morningId,
			status: 'present' as const,
			baseVersion: 0
		};
		await expect(
			correctAttendance(database, owner, { ...early, date: '2026-03-30' }, TUESDAY)
		).rejects.toEqual(new RuleError('before_joining'));
		expect((await dayOf(owner, parentId, '2026-03-30')).classes).toEqual([]);
	});

	it('refuses future days, days without that class, locked months and non-owners', async () => {
		const input = {
			memberId: parentId,
			batchId: morningId,
			status: 'present' as const,
			baseVersion: 0
		};
		await expect(
			correctAttendance(database, owner, { ...input, date: '2026-06-03' }, TUESDAY)
		).rejects.toEqual(new RuleError('future_day'));
		await expect(
			correctAttendance(database, owner, { ...input, date: '2026-05-31' }, TUESDAY)
		).rejects.toEqual(new RuleError('no_class'));
		await expect(
			correctAttendance(database, instructor, { ...input, date: MONDAY }, TUESDAY)
		).rejects.toBeInstanceOf(ForbiddenError);
		await lockMonth(database, owner, '2026-05');
		await expect(
			correctAttendance(database, owner, { ...input, date: '2026-05-30' }, TUESDAY)
		).rejects.toEqual(new RuleError('month_locked'));
		expect((await attendanceMonth(database.db, owner, parentId, '2026-05', TUESDAY)).locked).toBe(
			true
		);
	});
});

describe('which classes are marked', () => {
	it('tells apart classes not marked, partly marked and finished', async () => {
		expect(await markingOn(database.db, MONDAY)).toEqual(new Map());

		// Only looking at a class marks nobody.
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		const morning = await openRoster(database, owner, morningId, MONDAY);
		expect((await markingOn(database.db, MONDAY)).get(eveningId)).toEqual({
			finished: false,
			present: 0,
			marked: 0
		});

		await applyMarks(database, owner, MONDAY, [mark(evening.session.id, childId)]);
		await closeSession(database, owner, morning.session.id);
		const marking = await markingOn(database.db, MONDAY);
		expect(marking.get(eveningId)).toEqual({ finished: false, present: 1, marked: 1 });
		expect(marking.get(morningId)).toEqual({ finished: true, present: 0, marked: 1 });

		expect(await markingOn(database.db, TUESDAY)).toEqual(new Map());
	});
});

const pause = () => new Promise((done) => setTimeout(done, 400));

describe('what a refused mark tells the phone', () => {
	it('says nothing about the person when it may not be made', async () => {
		const evening = await openRoster(database, owner, eveningId, MONDAY);
		const morning = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(morning.session.id, parentId)], MONDAY);
		const nothing = { result: 'rejected', status: null, sessionId: null, version: 0 };

		const [forbidden] = await applyMarks(
			database,
			instructor,
			MONDAY,
			[mark(morning.session.id, parentId, 'absent', 1)],
			MONDAY
		);
		expect(forbidden).toMatchObject({ ...nothing, detail: 'forbidden' });
		const other = mark(evening.session.id, parentId);
		const [wrongDay] = await applyMarks(database, instructor, TUESDAY, [other], TUESDAY);
		expect(wrongDay).toMatchObject({ ...nothing, detail: 'wrong_session' });
	});

	it('gives a saved answer only to whoever sent that mark, while they still may', async () => {
		const { session } = await openRoster(database, instructor, eveningId, MONDAY);
		const sent = mark(session.id, childId);
		await applyMarks(database, instructor, MONDAY, [sent], MONDAY);
		const denied = { result: 'rejected', detail: 'forbidden', status: null, version: 0 };

		const stranger = await createUserWithRole(database, 'instructor');
		const wrong: [Actor, MarkOp][] = [
			[stranger, sent],
			[{ ...instructor, batchIds: [] }, sent],
			[instructor, { ...sent, memberId: parentId }],
			[instructor, { ...sent, intended: 'absent' }]
		];
		for (const [who, op] of wrong) {
			const [answer] = await applyMarks(database, who, MONDAY, [op], MONDAY);
			expect(answer).toMatchObject(denied);
		}
		const [again] = await applyMarks(database, instructor, MONDAY, [sent], MONDAY);
		expect(again).toMatchObject({ result: 'applied', status: 'present', version: 1 });
	});
});

describe('days nobody can have come', () => {
	it('refuses a mark before someone joined, and leaves them out of the search', async () => {
		const { id } = await registerMember(database, owner, {
			fullName: 'Naina Later',
			joiningDate: TUESDAY,
			category: 'senior',
			defaultBatchId: morningId,
			family: { kind: 'none' },
			guardians: []
		});
		const monday = await openRoster(database, owner, eveningId, MONDAY);
		const find = (sessionId: string) =>
			findVisitors(database.db, owner, sessionId, 'Naina', '2026-06-03');
		expect(await find(monday.session.id)).toEqual([]);
		const tuesday = await openRoster(database, owner, eveningId, TUESDAY);
		expect(await find(tuesday.session.id)).toHaveLength(1);
		const [result] = await applyMarks(database, owner, MONDAY, [mark(monday.session.id, id)]);
		expect(result).toMatchObject({ result: 'rejected', detail: 'before_joining' });
	});

	it('refuses marks and finishing on a day still to come, also for owners', async () => {
		const { session } = await openRoster(database, owner, morningId, TUESDAY);
		const [result] = await applyMarks(
			database,
			owner,
			TUESDAY,
			[mark(session.id, parentId)],
			MONDAY
		);
		expect(result).toMatchObject({ result: 'rejected', detail: 'future_day' });
		await expect(closeSession(database, owner, session.id, MONDAY)).rejects.toEqual(
			new RuleError('future_day')
		);
	});
});

describe('a class cancelled after people were marked', () => {
	it('stops counting absences straight away, and counts them again when it is back', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId)], MONDAY);
		await applyMarks(database, owner, MONDAY, [mark(session.id, parentId, 'absent', 1)], MONDAY);
		const status = async () =>
			(
				await database.db
					.select({ status: classSession.status })
					.from(classSession)
					.where(eq(classSession.id, session.id))
			)[0].status;
		for (const [kind, batchId] of [
			['holiday', null],
			['cancelled', morningId]
		] as const) {
			const { id } = await addCalendarException(database, owner, {
				date: MONDAY,
				batchId,
				kind,
				reason: null
			});
			expect(await status()).toBe('cancelled');
			await removeCalendarException(database, owner, id);
			expect(await status()).toBe('open');
		}
	});
});

describe('finishing a class while a tick is on its way', () => {
	it('waits for marks being saved', async () => {
		const { session } = await openRoster(database, owner, morningId, MONDAY);
		let finished = false;
		let closing: Promise<void>;
		await database.transaction(async (tx) => {
			await lockTimetable(tx, morningId, 'mark');
			closing = closeSession(database, owner, session.id, MONDAY).then(() => {
				finished = true;
			});
			await pause();
			expect(finished).toBe(false);
		});
		await closing!;
		expect(finished).toBe(true);
	});

	it('asks the owner about a tick that was read before the class was finished', async () => {
		const { session } = await openRoster(database, instructor, eveningId, MONDAY);
		let marking: ReturnType<typeof applyMarks>;
		await database.transaction(async (tx) => {
			await lockTimetable(tx, eveningId, 'change');
			marking = applyMarks(database, instructor, MONDAY, [mark(session.id, childId)], MONDAY);
			await pause();
			await tx
				.update(classSession)
				.set({ status: 'closed' })
				.where(eq(classSession.id, session.id));
		});
		expect((await marking!)[0]).toMatchObject({ result: 'review', detail: 'late_after_close' });
	});
});

it('answers a stand-in nothing once the class they took is cancelled', async () => {
	const helper = await createUserWithRole(database, 'instructor');
	const standIn: Actor = { ...helper, standIns: [{ batchId: eveningId, date: MONDAY }] };
	const { session } = await openRoster(database, standIn, eveningId, MONDAY);
	const sent = mark(session.id, childId);
	await applyMarks(database, standIn, MONDAY, [sent], MONDAY);
	await addCalendarException(database, owner, {
		date: MONDAY,
		batchId: eveningId,
		kind: 'cancelled',
		reason: null
	});
	const [again] = await applyMarks(database, standIn, MONDAY, [sent], MONDAY);
	expect(again).toMatchObject({ result: 'rejected', status: null, version: 0 });
});

it('opens a class as it stands after a calendar change being saved', async () => {
	let opening: ReturnType<typeof openRoster>;
	await database.transaction(async (tx) => {
		await addCalendarException({ ...database, transaction: (work) => work(tx) }, owner, {
			date: MONDAY,
			batchId: null,
			kind: 'holiday',
			reason: null
		});
		opening = openRoster(database, owner, morningId, MONDAY);
		await pause();
	});
	expect((await opening!).session.status).toBe('cancelled');
});
