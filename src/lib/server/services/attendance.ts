import { logError } from '../error-log';
import { error } from '@sveltejs/kit';
import { and, asc, eq, gte, ilike, inArray, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	attendance,
	attendanceOp,
	attendanceReview,
	batch,
	classSession,
	member,
	membership,
	membershipMember,
	membershipPeriod
} from '../db/schema';
import { coverageOn, renewalSoon } from '#lib/domain/billing.ts';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import { addDays } from '#lib/format.ts';
import { can, type Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { rebillDay } from './billing';
import { authorize, ForbiddenError, RuleError } from './errors';
import { assertOpen, isLocked, lockedForSave } from './ledger';
import { runningOn } from './memberships';
import {
	classesOn,
	classesOnDates,
	classLookup,
	lockTimetable,
	reconcile,
	type StudioClass
} from './schedule';

/** One mark or undo, as a device queued it. */
export type MarkOp = {
	/** Made by the device, so a retry can be recognised. */
	opId: string;
	sessionId: string;
	memberId: string;
	intended: 'present' | 'absent';
	/** The attendance version the device was looking at (0 when there was none). */
	baseVersion: number;
	/**
	 * An owner tapped this while the class was already shown as closed: a deliberate
	 * correction. Without it, a mark arriving after the class closed is checked first.
	 */
	correction?: boolean;
};

export type MarkResult = {
	sessionId: string | null;
	opId: string;
	/** `failed`: something unexpected went wrong; nothing was recorded, so the device retries. */
	result: 'applied' | 'unchanged' | 'review' | 'rejected' | 'failed';
	/** Why it went to review or was rejected. */
	detail: string | null;
	status: 'present' | 'absent' | null;
	version: number;
	followUp?: number;
};

export function assertQueueUser(actor: Actor, userId?: string) {
	// Older phones don't send the account that owns the queue.
	if (userId !== undefined && userId !== actor.userId) error(409);
}

export async function lockAttendanceDay(tx: Db, memberId: string, date: StudioDate) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${memberId} || ${date}))`);
}

const getSession = (db: Db, sessionId: string) => findSession(db, eq(classSession.id, sessionId));

async function findSession(db: Db, where: SQL | undefined) {
	const [found] = await db
		.select({
			id: classSession.id,
			batchId: classSession.batchId,
			batchName: batch.name,
			eligibility: batch.eligibility,
			date: classSession.date,
			startTime: classSession.startTime,
			endTime: classSession.endTime,
			status: classSession.status
		})
		.from(classSession)
		.innerJoin(batch, eq(batch.id, classSession.batchId))
		.where(where);
	return found ?? null;
}

/**
 * Reads a class while holding its batch's days (see lockTimetable): what was read before the
 * hold may have changed while waiting for it.
 */
async function holdSession(tx: Db, sessionId: string, reason: 'mark' | 'change') {
	const session = await getSession(tx, sessionId);
	if (session) await lockTimetable(tx, session.batchId, reason);
	return session && (await getSession(tx, sessionId));
}

/** Refuses to go on if this class isn't held after all, and keeps it so until the end of `tx`. */
export async function assertClassHeld(tx: Db, sessionId: string) {
	const session = await holdSession(tx, sessionId, 'mark');
	if (!session) throw new RuleError('not_found');
	if ((await reconcile(tx, session)) === 'cancelled') throw new RuleError('class_cancelled');
}

/** Standing in for another teacher opens their class, unless it was cancelled or moved away. */
async function authorizeClass(db: Db, actor: Actor, batchId: string, date: StudioDate) {
	authorize(actor, 'attendance.mark', undefined, batchId, date);
	if (actor.role === 'owner' || actor.batchIds.includes(batchId)) return;
	const classOn = await classLookup(db, [date]);
	if (classOn(batchId, date) !== 'expected') throw new ForbiddenError('attendance.mark');
}

/**
 * The roster for one batch on one studio date: its own members, plus anyone from another
 * batch who was marked here. Opening it creates the class session the marks attach to.
 */
export async function openRoster(
	database: Database,
	actor: Actor,
	batchId: string,
	date: StudioDate
) {
	await authorizeClass(database.db, actor, batchId, date);
	let [session, list] = await Promise.all([
		settledSession(database.db, batchId, date),
		classList(database.db, batchId, date)
	]);
	if (!session) {
		session = await database.transaction(async (tx) => {
			// Held, so a calendar change or a month being locked can't slip in halfway.
			await lockTimetable(tx, batchId, 'mark');
			return ensureSession(tx, batchId, date);
		});
		// Read before the class was brought up to date.
		list = await classList(database.db, batchId, date);
	}
	const sessionId = session.id;
	const { people, marks, flags } = list;
	const entries = [];
	for (const person of people) {
		const markRow = marks.find((m) => m.memberId === person.id);
		const here = markRow ? markRow.sessionId === sessionId : false;
		entries.push({
			memberId: person.id,
			fullName: person.fullName,
			category: person.category,
			visitor: person.defaultBatchId !== batchId,
			status: markRow?.status ?? null,
			here,
			/** Where they attended instead, if it was another batch. */
			elsewhere: markRow && !here && markRow.status === 'present' ? markRow.batchName : null,
			version: markRow?.version ?? 0,
			renewal: flags.get(person.id) ?? null
		});
	}
	return { session, entries };
}

/**
 * Who is on a class's list, their marks that day and what their plans need. Asked all at once
 * rather than one after another: every wait is a trip to the database.
 */
async function classList(db: Db, batchId: string, date: StudioDate) {
	const markedHere = db
		.select({ memberId: attendance.memberId })
		.from(attendance)
		.innerJoin(classSession, eq(classSession.id, attendance.sessionId))
		.where(and(eq(classSession.batchId, batchId), eq(classSession.date, date)));
	const listed = or(
		and(
			eq(member.defaultBatchId, batchId),
			eq(member.status, 'active'),
			lte(member.joiningDate, date)
		),
		inArray(member.id, markedHere)
	);
	const listedIds = db.select({ id: member.id }).from(member).where(listed);
	const [people, marks, plans] = await Promise.all([
		db
			.select({
				id: member.id,
				fullName: member.fullName,
				category: member.category,
				defaultBatchId: member.defaultBatchId
			})
			.from(member)
			.where(listed)
			.orderBy(asc(sql`lower(${member.fullName})`)),
		db
			.select({
				memberId: attendance.memberId,
				sessionId: attendance.sessionId,
				status: attendance.status,
				version: attendance.version,
				batchName: batch.name
			})
			.from(attendance)
			.innerJoin(classSession, eq(classSession.id, attendance.sessionId))
			.innerJoin(batch, eq(batch.id, classSession.batchId))
			.where(and(inArray(attendance.memberId, listedIds), eq(attendance.date, date))),
		// One row per paid month, and one for a plan without any.
		db
			.select({
				memberId: membershipMember.memberId,
				membershipId: membership.id,
				kind: membership.kind,
				from: membershipPeriod.from,
				to: membershipPeriod.to
			})
			.from(membershipMember)
			.innerJoin(membership, eq(membership.id, membershipMember.membershipId))
			.leftJoin(membershipPeriod, eq(membershipPeriod.membershipId, membership.id))
			.where(and(inArray(membershipMember.memberId, listedIds), runningOn(date)))
	]);
	return { people, marks, flags: renewalFlags(people, plans, date) };
}

/**
 * A past class to look at, not change: who was marked, and nothing is created by looking.
 * Teachers get this for their own batches.
 */
export async function pastRoster(
	db: Db,
	actor: Actor,
	batchId: string,
	date: StudioDate,
	today: StudioDate = studioToday()
) {
	await authorizeClass(db, actor, batchId, date);
	if (date > today) throw new RuleError('future_day', 'date');
	const [planned, [held]] = await Promise.all([
		classesOn(db, date).then((classes) => classes.find((c) => c.batchId === batchId)),
		db
			.select({
				id: classSession.id,
				batchName: batch.name,
				startTime: classSession.startTime,
				endTime: classSession.endTime,
				status: classSession.status
			})
			.from(classSession)
			.innerJoin(batch, eq(batch.id, classSession.batchId))
			.where(and(eq(classSession.batchId, batchId), eq(classSession.date, date)))
	]);
	const shown = held ?? planned;
	if (!shown) throw new RuleError('no_class');
	const marks = held
		? await db
				.select({
					memberId: member.id,
					fullName: member.fullName,
					status: attendance.status
				})
				.from(attendance)
				.innerJoin(member, eq(member.id, attendance.memberId))
				.where(eq(attendance.sessionId, held.id))
				.orderBy(asc(sql`lower(${member.fullName})`))
		: [];
	return {
		batchName: shown.batchName,
		startTime: shown.startTime,
		endTime: shown.endTime,
		// A finished class stands even if the calendar changed afterwards. An unfinished one that
		// left the timetable, such as a class moved here and back, never happened.
		cancelled: held?.status !== 'closed' && (!planned || planned.status === 'cancelled'),
		finished: held?.status === 'closed',
		marks
	};
}

/** How far a class's attendance has got. */
export type ClassMarking = { finished: boolean; present: number; marked: number };

/**
 * How far each batch's attendance has got on a date. A batch nobody has opened yet is left
 * out; one that was only opened has nobody marked.
 */
export async function markingOn(db: Db, date: StudioDate): Promise<Map<string, ClassMarking>> {
	const rows = await db
		.select({
			batchId: classSession.batchId,
			status: classSession.status,
			present: sql<number>`count(*) filter (where ${attendance.status} = 'present')::int`,
			marked: sql<number>`count(${attendance.memberId})::int`
		})
		.from(classSession)
		.leftJoin(attendance, eq(attendance.sessionId, classSession.id))
		.where(eq(classSession.date, date))
		.groupBy(classSession.id);
	return new Map(
		rows.map(({ batchId, status, present, marked }) => [
			batchId,
			{ finished: status === 'closed', present, marked }
		])
	);
}

/**
 * The day's classes, each with how far its attendance has got. A finished class was held as
 * recorded, whatever the calendar says since: it keeps its times, even off the timetable.
 */
export async function classesWithMarking(db: Db, date: StudioDate) {
	const [planned, marking, finished] = await Promise.all([
		classesOn(db, date),
		markingOn(db, date),
		db
			.select({
				batchId: classSession.batchId,
				date: classSession.date,
				startTime: classSession.startTime,
				endTime: classSession.endTime,
				batchName: batch.name,
				capacity: batch.capacity,
				eligibility: batch.eligibility,
				instructorUserId: batch.instructorUserId
			})
			.from(classSession)
			.innerJoin(batch, eq(batch.id, classSession.batchId))
			.where(and(eq(classSession.date, date), eq(classSession.status, 'closed')))
	]);
	const held = finished.map((session): StudioClass => ({
		...session,
		status: 'scheduled',
		reason: null
	}));
	const classes = [
		...planned.map((c) => {
			const session = held.find((h) => h.batchId === c.batchId);
			if (!session) return c;
			if (c.status === 'cancelled') return session;
			return { ...c, startTime: session.startTime, endTime: session.endTime };
		}),
		...held.filter((h) => !planned.some((c) => c.batchId === h.batchId))
	];
	return classes.map((c) => ({
		...c,
		marking: marking.get(c.batchId) ?? { finished: false, present: 0, marked: 0 }
	}));
}

/** The class session as it is, when opening it has nothing to create or bring up to date. */
async function settledSession(db: Db, batchId: string, date: StudioDate) {
	const [session, classes] = await Promise.all([
		findSession(db, and(eq(classSession.batchId, batchId), eq(classSession.date, date))),
		classesOn(db, date)
	]);
	if (!session || session.status === 'closed') return session;
	const planned = classes.find((c) => c.batchId === batchId);
	const same =
		planned &&
		(planned.status === 'cancelled') === (session.status === 'cancelled') &&
		planned.startTime === session.startTime &&
		planned.endTime === session.endTime;
	return same ? session : null;
}

/** The class session for a batch on a date, created on first use and kept in step with the calendar. */
async function ensureSession(db: Db, batchId: string, date: StudioDate) {
	const planned = (await classesOn(db, date)).find((c) => c.batchId === batchId);
	if (!planned) {
		// A finished class can still be opened after it left the timetable.
		const [kept] = await db
			.select({ id: classSession.id })
			.from(classSession)
			.where(
				and(
					eq(classSession.batchId, batchId),
					eq(classSession.date, date),
					eq(classSession.status, 'closed')
				)
			);
		if (!kept) throw new RuleError('no_class');
		return getSession(db, kept.id);
	}
	await db
		.insert(classSession)
		.values({
			batchId,
			date,
			startTime: planned.startTime,
			endTime: planned.endTime,
			status: planned.status === 'cancelled' ? 'cancelled' : 'open'
		})
		.onConflictDoNothing();
	const [{ id }] = await db
		.select({ id: classSession.id })
		.from(classSession)
		.where(and(eq(classSession.batchId, batchId), eq(classSession.date, date)));
	await reconcile(db, await getSession(db, id));
	return getSession(db, id);
}

/**
 * A gentle reminder for staff, for everyone on a roster at once: the monthly membership
 * has run out, or renews within a week, or they have no plan at all.
 */
function renewalFlags(
	people: { id: string }[],
	plans: {
		memberId: string;
		membershipId: string;
		kind: 'per_class' | 'monthly';
		from: StudioDate | null;
		to: StudioDate | null;
	}[],
	date: StudioDate
) {
	const flags = new Map<string, 'expired' | 'soon' | 'no_plan'>();
	const planned = new Set(plans.map((p) => p.memberId));
	for (const { id } of people) if (!planned.has(id)) flags.set(id, 'no_plan');
	for (const plan of plans.filter((p) => p.kind === 'monthly')) {
		const months = plans.flatMap((p) =>
			p.membershipId === plan.membershipId && p.from && p.to ? [{ from: p.from, to: p.to }] : []
		);
		const covered = coverageOn(months, date);
		if (!covered) flags.set(plan.memberId, 'expired');
		else if (renewalSoon(covered.to, date)) flags.set(plan.memberId, 'soon');
	}
	return flags;
}

/** Members who aren't on this class's list but may join it (eligibility allowing). */
export async function findVisitors(
	db: Db,
	actor: Actor,
	sessionId: string,
	search: string,
	today: StudioDate = studioToday()
) {
	const session = await getSession(db, sessionId);
	if (!session) throw new RuleError('not_found');
	await authorizeClass(db, actor, session.batchId, session.date);
	// Teachers only add someone to a class while it is today's.
	if (actor.role !== 'owner' && session.date !== today) throw new RuleError('class_not_today');
	const text = search.trim();
	if (text.length < 2) return [];
	const left =
		actor.role === 'owner' && session.date < today ? eq(member.status, 'inactive') : sql`false`;
	return db
		.select({
			id: member.id,
			fullName: member.fullName,
			category: member.category,
			// So a mark made on them later isn't mistaken for one made on stale data.
			version: sql<number>`coalesce(${attendance.version}, 0)`.mapWith(Number),
			status: attendance.status
		})
		.from(member)
		.leftJoin(
			attendance,
			and(eq(attendance.memberId, member.id), eq(attendance.date, session.date))
		)
		.where(
			and(
				// Correcting a past day, an owner may also add someone who has stopped coming since.
				or(and(eq(member.status, 'active'), ne(member.defaultBatchId, session.batchId)), left),
				ilike(member.fullName, `%${text}%`),
				lte(member.joiningDate, session.date),
				session.eligibility === 'all' ? undefined : eq(member.category, session.eligibility)
			)
		)
		.orderBy(asc(member.fullName))
		.limit(10);
}

/**
 * Applies marks queued by a device, each on its own so one failure doesn't block the
 * rest. Retries of the same op get the first answer back. Nothing another device did is
 * ever silently overwritten: a mark made on stale data goes to review instead.
 */
export async function applyMarks(
	database: Database,
	actor: Actor,
	date: StudioDate,
	ops: MarkOp[],
	today: StudioDate = studioToday()
): Promise<MarkResult[]> {
	const results: MarkResult[] = [];
	for (const op of ops) {
		try {
			results.push(await applyMark(database, actor, date, op, today));
		} catch (error) {
			// Nothing was recorded for this one; answer the rest and let the device retry it.
			logError('attendance mark failed', error, { opId: op.opId });
			results.push({
				opId: op.opId,
				result: 'failed',
				detail: null,
				sessionId: null,
				status: null,
				version: 0
			});
		}
	}
	return results;
}

async function applyMark(
	database: Database,
	actor: Actor,
	date: StudioDate,
	op: MarkOp,
	today: StudioDate
): Promise<MarkResult> {
	return database.transaction(async (tx) => {
		// One change at a time per person and day, so devices sending together can't both insert.
		await lockAttendanceDay(tx, op.memberId, date);
		const [seen] = await tx.select().from(attendanceOp).where(eq(attendanceOp.opId, op.opId));
		if (seen) return answerFor(tx, actor, seen, date, op);

		const finish = async (
			result: Exclude<MarkResult['result'], 'failed'>,
			detail: string | null,
			saved?: Pick<MarkResult, 'status' | 'version' | 'sessionId'>
		) => {
			await tx.insert(attendanceOp).values({
				opId: op.opId,
				memberId: op.memberId,
				sessionId: op.sessionId,
				intended: op.intended,
				result,
				detail,
				submittedBy: actor.userId
			});
			if (result === 'review') {
				await tx.insert(attendanceReview).values({ opId: op.opId, reason: detail ?? 'conflict' });
			}
			if (result === 'rejected') return refused(op, detail);
			const [current] = saved
				? [saved]
				: await tx
						.select()
						.from(attendance)
						.where(and(eq(attendance.memberId, op.memberId), eq(attendance.date, date)));
			return {
				opId: op.opId,
				result,
				detail,
				sessionId: current?.sessionId ?? null,
				status: current?.status ?? null,
				version: current?.version ?? 0,
				// A waiting mark was made without seeing what others recorded, even when it matched.
				followUp: result === 'applied' ? (current?.version ?? 0) : op.baseVersion
			};
		};

		const session = await getSession(tx, op.sessionId);
		if (!session || session.date !== date) return finish('rejected', 'wrong_session');
		if (!can(actor, 'attendance.mark', undefined, session.batchId, session.date))
			return finish('rejected', 'forbidden');
		if (date > today) return finish('rejected', 'future_day');
		// Read again: it may have been finished while this waited.
		const status = await reconcile(tx, (await holdSession(tx, session.id, 'mark')) ?? session);
		if (status === 'cancelled') return finish('rejected', 'class_cancelled');
		const [person] = await tx
			.select({
				id: member.id,
				status: member.status,
				category: member.category,
				joiningDate: member.joiningDate
			})
			.from(member)
			.where(eq(member.id, op.memberId));
		if (!person) return finish('rejected', 'unknown_member');
		if (op.intended === 'present' && date < person.joiningDate)
			return finish('rejected', 'before_joining');
		// A locked month's attendance (and so its bills) can't change until it's reopened.
		if (await lockedForSave(tx, date)) return finish('rejected', 'month_locked');

		const [current] = await tx
			.select()
			.from(attendance)
			.where(and(eq(attendance.memberId, op.memberId), eq(attendance.date, date)))
			.for('update');
		const currentVersion = current?.version ?? 0;

		// Same outcome already recorded (two phones marked the same person): merge.
		const alreadyThere =
			(op.intended === 'absent' && (!current || current.status === 'absent')) ||
			(op.intended === 'present' &&
				current?.status === 'present' &&
				current.sessionId === op.sessionId);
		if (alreadyThere)
			return finish('unchanged', null, current ?? { sessionId: null, status: null, version: 0 });

		// Owners correct a class they saw closed; anything else arriving after the close is checked first.
		if (status === 'closed' && !(actor.role === 'owner' && op.correction)) {
			return finish('review', 'late_after_close');
		}
		// Teachers take today's attendance; anything sent on a later day is checked by an owner.
		if (actor.role !== 'owner' && date !== today) return finish('review', 'late_sync');
		if (currentVersion !== op.baseVersion) return finish('review', 'changed_on_another_device');
		// A mark or undo here must not move or clear attendance taken in another class.
		if (current?.status === 'present' && current.sessionId !== op.sessionId) {
			return finish('review', 'present_in_another_class');
		}
		const eligible =
			(person.status === 'active' || (actor.role === 'owner' && date < today)) &&
			(session.eligibility === 'all' || session.eligibility === person.category);
		if (op.intended === 'present' && !eligible) return finish('review', 'not_eligible');

		const fields = {
			sessionId: attendance.sessionId,
			status: attendance.status,
			version: attendance.version
		};
		let saved;
		if (current) {
			[saved] = await tx
				.update(attendance)
				.set({
					status: op.intended,
					sessionId: op.sessionId,
					version: current.version + 1,
					updatedBy: actor.userId,
					updatedAt: new Date()
				})
				.where(eq(attendance.id, current.id))
				.returning(fields);
		} else {
			[saved] = await tx
				.insert(attendance)
				.values({
					memberId: op.memberId,
					date,
					sessionId: op.sessionId,
					status: op.intended,
					updatedBy: actor.userId
				})
				.returning(fields);
		}
		await rebillDay(tx, actor, op.memberId, date);
		return finish('applied', null, saved);
	});
}

/** A refusal says why, and nothing about what is recorded for that person. */
const refused = (op: MarkOp, detail: string | null): MarkResult => ({
	opId: op.opId,
	result: 'rejected',
	detail,
	sessionId: null,
	status: null,
	version: 0,
	followUp: op.baseVersion
});

/** The first answer again, for whoever sent that same mark and may still see the class. */
async function answerFor(
	db: Db,
	actor: Actor,
	seen: typeof attendanceOp.$inferSelect,
	date: StudioDate,
	op: MarkOp
): Promise<MarkResult> {
	const { baseVersion } = op;
	const session = await getSession(db, seen.sessionId);
	if (
		!session ||
		seen.submittedBy !== actor.userId ||
		seen.memberId !== op.memberId ||
		seen.sessionId !== op.sessionId ||
		seen.intended !== op.intended ||
		session.date !== date
	)
		return refused(op, 'forbidden');
	try {
		await authorizeClass(db, actor, session.batchId, date);
	} catch (error) {
		if (error instanceof ForbiddenError) return refused(op, 'forbidden');
		throw error;
	}
	if (seen.result === 'rejected') return refused(op, seen.detail);
	const [current] = await db
		.select()
		.from(attendance)
		.where(and(eq(attendance.memberId, seen.memberId), eq(attendance.date, session.date)));
	return {
		opId: seen.opId,
		result: seen.result,
		detail: seen.detail,
		sessionId: current?.sessionId ?? null,
		status: current?.status ?? null,
		version: current?.version ?? 0,
		// A waiting undo hasn't seen later corrections. Only an applied mark advanced its base.
		followUp: seen.result === 'applied' ? baseVersion + 1 : baseVersion
	};
}

/**
 * Ends a class: everyone expected who wasn't marked anywhere that day becomes absent.
 * Members who came to another batch keep their attendance there.
 */
export async function closeSession(
	database: Database,
	actor: Actor,
	sessionId: string,
	today: StudioDate = studioToday()
) {
	const session = await getSession(database.db, sessionId);
	if (!session) throw new RuleError('not_found');
	authorize(actor, 'attendance.mark', undefined, session.batchId, session.date);
	if (actor.role !== 'owner' && session.date !== today) throw new RuleError('class_not_today');
	if (session.date > today) throw new RuleError('future_day');

	await database.transaction(async (tx) => {
		// Waits for ticks being saved; any that come later see a finished class.
		const now = await holdSession(tx, session.id, 'change');
		await assertOpen(tx, session.date);
		if (!now || (await reconcile(tx, now)) !== 'open') throw new RuleError('class_not_open');
		const expected = await tx
			.select({ id: member.id })
			.from(member)
			.where(
				and(
					eq(member.defaultBatchId, session.batchId),
					eq(member.status, 'active'),
					// Nobody is absent from a class held before they joined.
					lte(member.joiningDate, session.date)
				)
			);
		if (expected.length) {
			await tx
				.insert(attendance)
				.values(
					expected.map((m) => ({
						memberId: m.id,
						date: session.date,
						sessionId,
						status: 'absent' as const,
						updatedBy: actor.userId
					}))
				)
				// Marks from other classes stay, except an undone one in a class that wasn't held.
				.onConflictDoUpdate({
					target: [attendance.memberId, attendance.date],
					set: {
						sessionId,
						version: sql`${attendance.version} + 1`,
						updatedBy: actor.userId,
						updatedAt: new Date()
					},
					setWhere: and(
						eq(attendance.status, 'absent'),
						inArray(
							attendance.sessionId,
							tx
								.select({ id: classSession.id })
								.from(classSession)
								.where(eq(classSession.status, 'cancelled'))
						)
					)
				});
		}
		await tx
			.update(classSession)
			.set({ status: 'closed', closedBy: actor.userId, closedAt: new Date() })
			.where(eq(classSession.id, sessionId));
		await audit(tx, actor, {
			action: 'session.close',
			entity: 'class_session',
			entityId: sessionId
		});
	});
}

/**
 * How a day looks on a person's attendance calendar:
 * came or missed (a mark), `expected` (their class, not marked yet or still to come),
 * `closed` (their class was cancelled or a holiday) or `none` (no class for them).
 */
export type CalendarStatus = 'present' | 'absent' | 'expected' | 'closed' | 'none';

export type CalendarDay = {
	date: StudioDate;
	status: CalendarStatus;
	/** The class the mark is in, or the person's own class. */
	batchName: string | null;
	/** For owners: the classes running that day the person could be marked in. */
	classes: { batchId: string; batchName: string }[];
	/** The mark's version (0 when none), sent back with a correction to catch a clash. */
	version: number;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** One person's month, day by day, for anyone who may open that person's page. */
export async function attendanceMonth(
	db: Db,
	actor: Actor,
	memberId: string,
	month: string,
	today: StudioDate = studioToday()
) {
	if (!MONTH.test(month)) throw new RuleError('invalid_month', 'month');
	const [person] = await db
		.select({
			id: member.id,
			fullName: member.fullName,
			category: member.category,
			joiningDate: member.joiningDate,
			defaultBatchId: member.defaultBatchId
		})
		.from(member)
		.where(eq(member.id, memberId));
	const target = { memberId, defaultBatchId: person?.defaultBatchId ?? null };
	if (!can(actor, 'member.view', target)) throw new ForbiddenError('member.view');
	if (!person) throw new RuleError('not_found');

	const from = `${month}-01`;
	const next = addDays(`${month}-28`, 4).slice(0, 7) + '-01';
	const dates: StudioDate[] = [];
	for (let d = from; d < next; d = addDays(d, 1)) dates.push(d);

	const [schedule, marks, locked] = await Promise.all([
		classesOnDates(db, dates),
		db
			.select({
				date: attendance.date,
				status: attendance.status,
				version: attendance.version,
				batchName: batch.name,
				sessionStatus: classSession.status
			})
			.from(attendance)
			.innerJoin(classSession, eq(classSession.id, attendance.sessionId))
			.innerJoin(batch, eq(batch.id, classSession.batchId))
			.where(
				and(
					eq(attendance.memberId, memberId),
					gte(attendance.date, from),
					lt(attendance.date, next)
				)
			),
		isLocked(db, from)
	]);
	const owner = actor.role === 'owner';
	const days: CalendarDay[] = dates.map((date) => {
		const classes = schedule.get(date) ?? [];
		const own = classes.find((c) => c.batchId === person.defaultBatchId);
		const mark = marks.find((m) => m.date === date);
		// Nobody missed a class that wasn't held.
		const marked = mark?.status === 'absent' && mark.sessionStatus === 'cancelled' ? null : mark;
		const status: CalendarStatus = marked
			? marked.status
			: !own || date < person.joiningDate
				? 'none'
				: own.status === 'cancelled'
					? 'closed'
					: 'expected';
		const choices =
			owner && date <= today && date >= person.joiningDate
				? classes
						.filter((c) => c.status !== 'cancelled')
						.filter((c) => c.eligibility === 'all' || c.eligibility === person.category)
						.sort(
							(a, b) =>
								Number(b.batchId === person.defaultBatchId) -
								Number(a.batchId === person.defaultBatchId)
						)
						.map((c) => ({ batchId: c.batchId, batchName: c.batchName }))
				: [];
		return {
			date,
			status,
			batchName: marked?.batchName ?? own?.batchName ?? null,
			classes: choices,
			version: mark?.version ?? 0
		};
	});
	return {
		memberId,
		fullName: person.fullName,
		month,
		today,
		locked,
		days,
		present: days.filter((d) => d.status === 'present').length,
		absent: days.filter((d) => d.status === 'absent').length
	};
}

export type CorrectionInput = {
	memberId: string;
	date: StudioDate;
	batchId: string;
	status: 'present' | 'absent';
	/** The day's version the owner was looking at; a newer one means someone else changed it. */
	baseVersion: number;
};

/**
 * An owner sets what really happened on a past day, even after the class was closed.
 * One mark per person per day: it moves to the chosen class, and any day charge follows.
 */
export async function correctAttendance(
	database: Database,
	actor: Actor,
	input: CorrectionInput,
	today: StudioDate = studioToday()
) {
	authorize(actor, 'attendance.correct');
	if (input.date > today) throw new RuleError('future_day');
	await database.transaction(async (tx) => {
		await lockAttendanceDay(tx, input.memberId, input.date);
		await assertOpen(tx, input.date);
		const [person] = await tx
			.select({ id: member.id, category: member.category, joiningDate: member.joiningDate })
			.from(member)
			.where(eq(member.id, input.memberId));
		if (!person) throw new RuleError('not_found');
		if (input.date < person.joiningDate) throw new RuleError('before_joining');
		await lockTimetable(tx, input.batchId, 'mark');
		const session = await ensureSession(tx, input.batchId, input.date);
		if (session.status === 'cancelled') throw new RuleError('class_cancelled');
		if (
			input.status === 'present' &&
			session.eligibility !== 'all' &&
			session.eligibility !== person.category
		) {
			throw new RuleError('not_eligible');
		}

		const [current] = await tx
			.select()
			.from(attendance)
			.where(and(eq(attendance.memberId, input.memberId), eq(attendance.date, input.date)))
			.for('update');
		if (current?.status === input.status && current.sessionId === session.id) return;
		if ((current?.version ?? 0) !== input.baseVersion) throw new RuleError('changed_elsewhere');
		if (current) {
			await tx
				.update(attendance)
				.set({
					status: input.status,
					sessionId: session.id,
					version: current.version + 1,
					updatedBy: actor.userId,
					updatedAt: new Date()
				})
				.where(eq(attendance.id, current.id));
		} else {
			await tx.insert(attendance).values({
				memberId: input.memberId,
				date: input.date,
				sessionId: session.id,
				status: input.status,
				updatedBy: actor.userId
			});
		}
		await rebillDay(tx, actor, input.memberId, input.date);
		await audit(tx, actor, {
			action: 'attendance.correct',
			entity: 'member',
			entityId: input.memberId,
			data: {
				date: input.date,
				batchId: input.batchId,
				from: current?.status ?? null,
				to: input.status
			}
		});
	});
}
