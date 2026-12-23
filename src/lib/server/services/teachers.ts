import { and, asc, desc, eq, exists, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { batch, classTeacher, expense, userProfile } from '../db/schema';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { addDays } from '#lib/format.ts';
import { classesWithMarking } from './attendance';
import { audit } from './audit';
import { authorize, RuleError } from './errors';
import { assertOpen, isLocked } from './ledger';
import { classLookup } from './schedule';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Teachers may see their own record; everyone else's is for owners. */
function authorizeRecord(actor: Actor, userId: string) {
	if (actor.role === 'instructor' && actor.userId === userId) return;
	authorize(actor, 'teachers.manage');
}

async function getTeacher(db: Db, userId: string) {
	const [found] = await db
		.select({ userId: userProfile.userId, name: userProfile.displayName })
		.from(userProfile)
		.where(
			and(
				eq(userProfile.userId, userId),
				// Owners can teach a batch too, and someone who has left keeps their history.
				or(
					inArray(userProfile.role, ['instructor', 'owner']),
					exists(
						db
							.select({ one: sql`1` })
							.from(classTeacher)
							.where(eq(classTeacher.teacherUserId, userId))
					)
				)
			)
		);
	if (!found) throw new RuleError('not_found');
	return found;
}

/** Everyone who teaches now, to pick from. */
export async function listTeachers(db: Db, actor: Actor) {
	authorize(actor, 'teachers.manage');
	return db
		.select({ userId: userProfile.userId, name: userProfile.displayName })
		.from(userProfile)
		.where(and(eq(userProfile.role, 'instructor'), eq(userProfile.active, true)))
		.orderBy(asc(userProfile.displayName));
}

/** Everyone who can take a class when its teacher is away: teachers, and owners themselves. */
async function listStandIns(db: Db) {
	return db
		.select({ userId: userProfile.userId, name: userProfile.displayName })
		.from(userProfile)
		.where(and(inArray(userProfile.role, ['instructor', 'owner']), eq(userProfile.active, true)))
		.orderBy(asc(userProfile.displayName));
}

/** The day's classes with their teacher, whether they came, and who took the class instead. */
export async function classTeachersOn(db: Db, actor: Actor, date: StudioDate) {
	authorize(actor, 'teachers.manage');
	const [classes, marks, people, standIns] = await Promise.all([
		classesWithMarking(db, date),
		db.select().from(classTeacher).where(eq(classTeacher.date, date)),
		db.select({ userId: userProfile.userId, name: userProfile.displayName }).from(userProfile),
		listStandIns(db)
	]);
	const person = (userId: string | null) => people.find((p) => p.userId === userId) ?? null;
	return {
		classes: classes
			.filter((c) => c.status !== 'cancelled')
			.map((c) => {
				const mark = marks.find((row) => row.batchId === c.batchId);
				return {
					batchId: c.batchId,
					batchName: c.batchName,
					teacher: person(mark?.teacherUserId ?? c.instructorUserId),
					status: mark?.status ?? null,
					standIn: person(mark?.standInUserId ?? null)
				};
			}),
		standIns
	};
}

/**
 * An owner marks whether a class's teacher came, or is on leave on a day to come, and who
 * takes the class instead. Null takes the mark back: not marked, never absent.
 */
export async function markClassTeacher(
	database: Database,
	actor: Actor,
	input: {
		batchId: string;
		date: StudioDate;
		status: 'present' | 'absent' | null;
		/** Left out, whoever already stands in stays; null takes them off. */
		standInUserId?: string | null;
	},
	today: StudioDate = studioToday()
) {
	authorize(actor, 'teachers.manage');
	const { batchId, date, status } = input;
	if (status === 'present' && date > today) throw new RuleError('future_day', 'date');
	await database.transaction(async (tx) => {
		// One at a time for each class: before its first mark there is no row to lock.
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`class-teacher:${batchId}:${date}`}))`
		);
		await assertOpen(tx, date);
		const [before] = await tx
			.select()
			.from(classTeacher)
			.where(and(eq(classTeacher.batchId, batchId), eq(classTeacher.date, date)))
			.for('update');
		if (!status && !before) {
			// Nothing to take back: the app's screen already shows that, but Claude must be told.
			if (actor.via) throw new RuleError('teacher_not_marked');
			return;
		}
		const chosen = input.standInUserId === undefined ? before?.standInUserId : input.standInUserId;
		const standInUserId = status === 'absent' ? (chosen ?? null) : null;
		const held = (await classesWithMarking(tx, date)).find((c) => c.batchId === batchId);
		// Whose class it was stays as first marked, even if the batch has a new teacher since.
		const teacherUserId = before?.teacherUserId ?? held?.instructorUserId ?? null;
		if (status) {
			if (!held || held.status === 'cancelled') throw new RuleError('no_class');
			if (!teacherUserId) throw new RuleError('no_teacher');
			if (
				standInUserId &&
				(standInUserId === teacherUserId ||
					!(await listStandIns(tx)).some((p) => p.userId === standInUserId))
			)
				throw new RuleError('invalid_stand_in', 'standInUserId');
			const values = { status, standInUserId, markedBy: actor.userId, updatedAt: new Date() };
			await tx
				.insert(classTeacher)
				.values({ batchId, date, teacherUserId, ...values })
				.onConflictDoUpdate({ target: [classTeacher.batchId, classTeacher.date], set: values });
		} else {
			await tx
				.delete(classTeacher)
				.where(and(eq(classTeacher.batchId, batchId), eq(classTeacher.date, date)));
		}
		await audit(tx, actor, {
			action: 'teacher.attendance',
			entity: 'batch',
			entityId: batchId,
			data: { date, status, teacherUserId, standInUserId }
		});
	});
}

/**
 * One teacher's month, batch by batch: came, missed, not marked, or closed when the class was
 * cancelled. Then the classes they took for someone else, including ones still to come.
 */
export async function teacherMonth(
	db: Db,
	actor: Actor,
	userId: string,
	month: string,
	today: StudioDate = studioToday()
) {
	authorizeRecord(actor, userId);
	if (!MONTH.test(month)) throw new RuleError('invalid_month', 'month');
	const teacher = await getTeacher(db, userId);
	const from = `${month}-01`;
	const next = addDays(`${month}-28`, 4).slice(0, 7) + '-01';
	const dates: StudioDate[] = [];
	for (let d = from; d < next; d = addDays(d, 1)) dates.push(d);

	const [names, marks, assigned, locked] = await Promise.all([
		db
			.select({ id: batch.id, name: batch.name, instructorUserId: batch.instructorUserId })
			.from(batch)
			.orderBy(asc(batch.sort), asc(batch.createdAt)),
		db
			.select()
			.from(classTeacher)
			.where(and(gte(classTeacher.date, from), lt(classTeacher.date, next))),
		db
			.select({
				batchId: classTeacher.batchId,
				batchName: batch.name,
				date: classTeacher.date,
				insteadOf: userProfile.displayName
			})
			.from(classTeacher)
			.innerJoin(batch, eq(batch.id, classTeacher.batchId))
			.innerJoin(userProfile, eq(userProfile.userId, classTeacher.teacherUserId))
			.where(
				and(
					eq(classTeacher.standInUserId, userId),
					gte(classTeacher.date, from),
					// This month also shows what is coming up after it.
					month === today.slice(0, 7) ? undefined : lt(classTeacher.date, next)
				)
			)
			.orderBy(desc(classTeacher.date), asc(batch.sort)),
		isLocked(db, from)
	]);
	const shown = [...new Set([...dates, ...assigned.map((a) => a.date)])];
	const classOn = await classLookup(db, shown);
	const batches = names
		// Their batches now, and any they were marked for this month before it changed hands.
		.filter(
			(b) =>
				b.instructorUserId === userId ||
				marks.some((mark) => mark.batchId === b.id && mark.teacherUserId === userId)
		)
		.map((b) => {
			const days = dates.map((date) => {
				const mark = marks.find((row) => row.batchId === b.id && row.date === date);
				const theirs = mark ? mark.teacherUserId === userId : b.instructorUserId === userId;
				const planned = classOn(b.id, date);
				// A mark on a class since cancelled or moved away counts for nothing.
				const status = !theirs
					? ('none' as const)
					: mark && planned === 'expected'
						? mark.status
						: planned;
				return { date, status, batchName: b.name };
			});
			const count = (status: 'present' | 'absent') =>
				// Leave still to come isn't a missed class yet.
				days.filter((day) => day.status === status && day.date <= today).length;
			return {
				batchId: b.id,
				batchName: b.name,
				days,
				present: count('present'),
				absent: count('absent')
			};
		});
	const standIns = assigned.filter((a) => classOn(a.batchId, a.date) === 'expected');
	return { name: teacher.name, batches, standIns, locked };
}

/** What a teacher was paid, newest month first. Undone entries and owners' notes stay out. */
export async function teacherPay(db: Db, actor: Actor, userId: string) {
	authorizeRecord(actor, userId);
	return db
		.select({
			id: expense.id,
			forMonth: expense.forMonth,
			paidOn: expense.spentOn,
			amountPaise: expense.amountPaise
		})
		.from(expense)
		.where(and(eq(expense.teacherUserId, userId), isNull(expense.reversedAt)))
		.orderBy(desc(expense.forMonth), desc(expense.spentOn), desc(expense.createdAt));
}
