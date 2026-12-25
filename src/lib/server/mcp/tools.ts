import { logError } from '../error-log';
import type { McpServer } from '@modelcontextprotocol/server';
import { sql } from 'drizzle-orm';
import * as z from 'zod/v4';
import { studioToday } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { m } from '#lib/paraglide/messages.js';
import { COLUMN_ACCESS, TABLE_ACCESS } from '../db/claude-login';
import type { Database } from '../db/client';
import { listActivity } from '../services/activity';
import { addAnnouncement } from '../services/announcements';
import type { KeyPowers } from '../services/api-keys';
import { attendanceMonth, classesWithMarking, correctAttendance } from '../services/attendance';
import { studioOverview } from '../services/dashboard';
import { changeSql, lookUpSql } from '../services/direct-sql';
import { ForbiddenError, RuleError } from '../services/errors';
import { expenseCategories, moneySummary, recordExpense } from '../services/finance';
import {
	editMember,
	getMember,
	listMembers,
	registerMember,
	setMemberStatus
} from '../services/members';
import { listPackages } from '../services/packages';
import {
	PayerUnclearError,
	partyOfMember,
	payersWithDues,
	payerSummary,
	recordMemberPayment
} from '../services/payments';
import { startPlan } from '../services/plans';
import {
	addCalendarException,
	listBatches,
	listCalendarExceptions,
	moveClass,
	removeCalendarException
} from '../services/schedule';
import { listTeachers, markClassTeacher } from '../services/teachers';

export type ToolContext = {
	database: Database;
	actor: Actor;
	powers: KeyPowers;
	/** The limited login for direct questions and changes; without it those tools aren't offered. */
	claudeUrl?: string;
};

/** In small letters, as they are stored: payers are found by the text of their id. */
const id = z.uuid().toLowerCase();
const day = z.iso.date().describe('YYYY-MM-DD');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const rupees = z.number().nonnegative().multipleOf(0.01).describe('In rupees');
const requestId = z
	.uuid()
	.toLowerCase()
	.describe(
		'A new UUID for each entry. Send the same one when retrying, so it is saved only once.'
	);
const paise = (amount: number) => Math.round(amount * 100);

const guardian = z.strictObject({
	guardianMemberId: id
		.nullish()
		.describe(
			'Set when they are a member themselves, and leave name, phone and email out: theirs are used. For a kid it lets them in: send it as it is now'
		),
	name: z.string().nullish(),
	phone: z.string().nullish().describe('10 digits'),
	email: z
		.string()
		.nullish()
		.describe(
			'Only for a kid’s guardian. Lets them sign in and see the child, so send it exactly as it is now'
		),
	relation: z.string().nullish()
});
const memberFields = {
	fullName: z.string().min(1),
	category: z.enum(['junior', 'senior']).describe('junior = Kids, senior = Adults'),
	defaultBatchId: id,
	joiningDate: day,
	phone: z.string().nullish().describe('10 digits. Adults only: kids have their guardians’'),
	dateOfBirth: day.nullish(),
	gender: z.enum(['female', 'male', 'other']).nullish(),
	address: z.string().nullish(),
	guardians: z.array(guardian).describe('A kid’s guardians, or an adult’s emergency contacts')
};

/** The app's own English wording for a broken rule. */
function ruleText(code: string) {
	const messages = m as unknown as Record<
		string,
		((inputs: object, options: { locale: 'en' }) => string) | undefined
	>;
	return messages[`err_${code}`]?.({}, { locale: 'en' }) ?? code;
}

/** What went wrong, in words Claude can act on. Anything unexpected stays in the server's log. */
function explain(error: unknown) {
	if (error instanceof PayerUnclearError)
		return `${ruleText(error.code)} ${JSON.stringify(error.payers)}`;
	if (error instanceof RuleError)
		return ruleText(error.code) + (error.field ? ` (${error.field})` : '');
	if (error instanceof ForbiddenError) return 'This key may not do that.';
	// Postgres refusing a direct question or change: Claude wrote the SQL, so it needs the reason.
	if (error instanceof Error && 'severity' in error) return `Postgres: ${error.message}`;
	logError('a tool for Claude failed', error);
	return 'Something went wrong, and nothing may have been saved. Look before trying again.';
}

export function registerTools(server: McpServer, context: ToolContext) {
	const { database, actor, powers, claudeUrl } = context;
	const { db } = database;
	const today = studioToday();

	const answer = async (work: () => Promise<unknown>) => {
		try {
			const result = (await work()) ?? { done: true };
			return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
		} catch (e) {
			return { content: [{ type: 'text' as const, text: explain(e) }], isError: true };
		}
	};
	// Strict: a detail a tool doesn't take is refused, never dropped as if it had been saved.
	const look = <T extends z.ZodRawShape>(
		name: string,
		description: string,
		shape: T,
		work: (input: z.output<z.ZodObject<T>>) => Promise<unknown>
	) =>
		server.registerTool(
			name,
			{
				description,
				inputSchema: z.strictObject(shape),
				annotations: { readOnlyHint: true, openWorldHint: false }
			},
			(input) => answer(() => work(input))
		);
	const change = <T extends z.ZodRawShape>(
		name: string,
		description: string,
		shape: T,
		work: (input: z.output<z.ZodObject<T>>) => Promise<unknown>
	) =>
		server.registerTool(
			name,
			{
				description,
				inputSchema: z.strictObject(shape),
				annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
			},
			(input) => answer(() => work(input))
		);

	look(
		'studio_today',
		'Today at the studio: classes and whether they are marked, birthdays, new and returning members, coming holidays. Also every batch, teacher, plan price and expense category with its id.',
		{},
		async () => {
			const [overview, batches, teachers, packages, categories] = await Promise.all([
				studioOverview(db, actor, today),
				listBatches(db),
				listTeachers(db, actor),
				listPackages(db, today),
				expenseCategories(db)
			]);
			return { today, ...overview, batches, teachers, packages, expenseCategories: categories };
		}
	);
	look(
		'find_members',
		'Finds members by part of a name or phone number, batch or status. Leave everything out for all active members.',
		{
			search: z.string().optional(),
			batchId: id.optional(),
			status: z.enum(['active', 'inactive', 'all']).default('active'),
			withFeesDue: z.boolean().optional()
		},
		async ({ withFeesDue, ...filter }) =>
			(await listMembers(db, actor, { ...filter, due: withFeesDue ? today : undefined })).map(
				(found) => ({
					id: found.id,
					fullName: found.fullName,
					category: found.category,
					status: found.status,
					phone: found.phone,
					batchName: found.batchName
				})
			)
	);
	look(
		'member_details',
		'One member: details, contacts, fees and one month of attendance. Health notes are never included.',
		{ memberId: id, month: month.optional().describe('YYYY-MM; this month when left out') },
		async (input) => {
			const found = await getMember(db, actor, input.memberId);
			if (!found) throw new RuleError('not_found');
			const party = await partyOfMember(db, input.memberId);
			const [attendance, fees] = await Promise.all([
				attendanceMonth(db, actor, input.memberId, input.month ?? today.slice(0, 7)),
				payerSummary(db, actor, party)
			]);
			// Left out rather than empty, so nobody reads it as "no health notes".
			return { ...found, privateNote: undefined, attendance, fees };
		}
	);
	look(
		'classes_on',
		'The classes on one day, with their times and how many came.',
		{ date: day },
		({ date }) => classesWithMarking(db, date)
	);
	look(
		'calendar_changes',
		'Holidays, cancelled, moved and extra classes between two days.',
		{ from: day, to: day },
		({ from, to }) => listCalendarExceptions(db, from, to)
	);
	look(
		'who_owes_fees',
		'Every family or person with fees still to pay, most first.',
		{},
		async () => {
			const { count, payers } = await payersWithDues(db, actor);
			return { count, payers: payers.map(({ due, ...p }) => ({ ...p, dueRupees: due / 100 })) };
		}
	);
	look(
		'money_summary',
		'Money in and out between two days, by kind, and what each account holds.',
		{ from: day, before: day.describe('The day after the last one to count, YYYY-MM-DD') },
		({ from, before }) => moneySummary(db, actor, from, before)
	);
	look(
		'recent_activity',
		'Who changed what, newest first.',
		{ limit: z.number().int().min(1).max(100).default(30), before: z.string().optional() },
		async (filters) => {
			const { rows, next } = await listActivity(db, actor, filters);
			return {
				rows: rows.map((r) => ({
					...r,
					// Changes to access name people by the email they were invited with, and keys.
					target: r.area === 'access' ? null : r.target,
					via: r.via && r.via !== actor.via?.name ? 'another key' : r.via
				})),
				next
			};
		}
	);

	if (claudeUrl) {
		look('describe_database', 'The tables and columns that look_up_sql can read.', {}, async () => {
			const open = [...TABLE_ACCESS.change, ...TABLE_ACCESS.limited, ...TABLE_ACCESS.view].map(
				(name) => sql`${name}`
			);
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- raw results are untyped on the shared Db type
			const { rows } = (await db.execute(sql`
					select table_name, json_agg(column_name || ' ' || udt_name order by ordinal_position) as columns
					from information_schema.columns
					where table_schema = 'public' and table_name in (${sql.join(open, sql`, `)})
					group by table_name order by table_name
				`)) as unknown as { rows: { table_name: string; columns: string[] }[] };
			return Object.fromEntries(
				rows.map(({ table_name: table, columns }) => {
					const open = COLUMN_ACCESS[table];
					const readable = open ? columns.filter((c) => open.includes(c.split(' ')[0])) : columns;
					return [table, readable.join(', ')];
				})
			);
		});
		look(
			'look_up_sql',
			'Answers a question with one PostgreSQL select, up to 500 rows. For anything the other tools don’t cover.',
			{ sql: z.string().min(1).max(20_000) },
			(input) => lookUpSql(claudeUrl, actor, input.sql)
		);
	}

	if (powers.change) {
		change(
			'add_member',
			'Adds a new member. Check with find_members first that they aren’t there already. Emails, and linking a kid to a guardian who is a member, are added in the app.',
			{ ...memberFields, guardians: memberFields.guardians.default([]), familyId: id.nullish() },
			({ familyId, ...input }) =>
				registerMember(database, actor, {
					...input,
					family: familyId ? { kind: 'existing', familyId } : { kind: 'none' }
				})
		);
		change(
			'edit_member',
			'Changes some details of a member. Whatever is left out stays; guardians, when given, replace the whole list. Emails, a kid’s linked guardians and any other change to who can sign in are made in the app.',
			{ memberId: id, reason: z.string().min(1), ...z.object(memberFields).partial().shape },
			async ({ memberId, reason, ...edits }) => {
				if (Object.values(edits).every((value) => value === undefined))
					throw new RuleError('nothing_to_change');
				await editMember(database, actor, memberId, { ...edits, reason });
			}
		);
		change(
			'set_member_active',
			'Makes a member active or inactive.',
			{ memberId: id, active: z.boolean(), reason: z.string().optional() },
			({ memberId, active, reason }) =>
				setMemberStatus(database, actor, memberId, active ? 'active' : 'inactive', reason)
		);
		change(
			'start_plan',
			'Starts a fee plan for one member, or for two who pay as a pair. Plans and prices are in studio_today.',
			{
				kind: z.enum(['per_class', 'monthly']),
				packageId: z.string().min(1).describe('A plan’s id from studio_today, such as senior'),
				memberIds: z.array(id).min(1).max(2),
				startDate: day,
				customRate: rupees.nullish().describe('An agreed price in rupees instead of the usual one')
			},
			({ customRate, ...input }) =>
				startPlan(database, actor, {
					...input,
					customRatePaise: customRate == null ? null : paise(customRate)
				})
		);
		change(
			'record_payment',
			'Records fees received from a member or their family and makes the receipt. The oldest bills are settled first. If another family pays for the member’s plan, nothing is saved until you say whose money it is: ask the person, never guess.',
			{
				requestId,
				memberId: id,
				receivedOn: day,
				cash: rupees.default(0),
				upi: rupees.default(0),
				payer: z
					.string()
					.optional()
					.describe('Only after being asked which family paid: one of the payers offered'),
				note: z.string().optional()
			},
			async (input) => {
				if (input.receivedOn > today) throw new RuleError('future_date');
				return recordMemberPayment(database, actor, {
					opId: input.requestId,
					memberId: input.memberId,
					payer: input.payer,
					receivedOn: input.receivedOn,
					cashPaise: paise(input.cash),
					upiPaise: paise(input.upi),
					note: input.note
				});
			}
		);
		change(
			'record_expense',
			'Records money the studio spent. For a teacher’s pay, give teacherUserId and forMonth together and leave payee out.',
			{
				requestId,
				spentOn: day,
				category: z.string().describe('An expense category’s code from studio_today'),
				amount: rupees,
				method: z.enum(['cash', 'bank']),
				payee: z.string().optional(),
				note: z.string().optional(),
				teacherUserId: id.optional(),
				forMonth: month.optional().describe('YYYY-MM')
			},
			({ requestId: opId, amount, ...input }) => {
				if (input.spentOn > today) throw new RuleError('future_date');
				// Pay needs both, and is always to that teacher: never drop part of what was asked.
				const { teacherUserId, forMonth, payee } = input;
				if (!teacherUserId !== !forMonth || (teacherUserId && payee))
					throw new RuleError('pay_incomplete');
				return recordExpense(database, actor, { ...input, opId, amountPaise: paise(amount) });
			}
		);
		change(
			'mark_attendance',
			'Sets whether one member came to a class today or on an earlier day. Any fee for that day follows.',
			{
				memberId: id,
				batchId: id,
				date: day,
				status: z.enum(['present', 'absent']),
				version: z
					.number()
					.int()
					.min(0)
					.describe(
						'That day’s version in member_details when you looked, or 0 if it had none. Refused if someone has changed the day since: look again and check with the person.'
					)
			},
			({ version: baseVersion, ...input }) =>
				correctAttendance(database, actor, { ...input, baseVersion })
		);
		change(
			'mark_teacher',
			'Marks whether a class’s teacher came. When absent, another teacher can take the class. Present or null (which clears the mark) also takes any stand-in off.',
			{
				batchId: id,
				date: day,
				status: z.enum(['present', 'absent']).nullable(),
				standInUserId: id
					.nullish()
					.describe('Left out, whoever already stands in stays. Null takes them off.')
			},
			(input) => {
				if (input.standInUserId && input.status !== 'absent')
					throw new RuleError('stand_in_when_absent');
				return markClassTeacher(database, actor, input);
			}
		);
		change(
			'add_calendar_change',
			'Adds a holiday, or cancels, retimes or adds one class. Leave the batch out only for a holiday of the whole studio. Times go with rescheduled and special only.',
			{
				kind: z.enum(['holiday', 'cancelled', 'rescheduled', 'special']),
				date: day,
				batchId: id.nullish(),
				startTime: time.nullish(),
				endTime: time.nullish(),
				reason: z.string().nullish()
			},
			(input) => {
				const timed = input.kind === 'rescheduled' || input.kind === 'special';
				if (!timed && (input.startTime || input.endTime)) throw new RuleError('times_not_used');
				return addCalendarException(database, actor, {
					...input,
					batchId: input.batchId ?? null,
					reason: input.reason ?? null
				});
			}
		);
		change(
			'move_class',
			'Holds one batch’s class on another day instead.',
			{
				batchId: id,
				date: day,
				toDate: day,
				startTime: time.nullish(),
				endTime: time.nullish(),
				reason: z.string().nullish()
			},
			(input) => moveClass(database, actor, { ...input, reason: input.reason ?? null })
		);
		change(
			'remove_calendar_change',
			'Takes a holiday or class change off the calendar. Its id is in calendar_changes.',
			{ id },
			(input) => removeCalendarException(database, actor, input.id)
		);
		change(
			'post_notice',
			'Posts a notice everyone sees on Home between two days.',
			{
				title: z.string().min(1),
				body: z.string().nullish(),
				startsOn: day,
				endsOn: day.nullish()
			},
			(input) =>
				addAnnouncement(database, actor, {
					...input,
					body: input.body ?? null,
					endsOn: input.endsOn ?? null
				})
		);
	}

	if (powers.database && claudeUrl) {
		change(
			'change_database',
			'Runs one insert, update, delete or merge (a “with” part may only look things up) past the app’s rules: no bills, receipts, books or totals are kept in step. Only when no other tool can do it, after showing the person the exact rows and getting their yes. Closed here: emails, guardian links, kid or adult, a member’s usual batch or family, a batch’s teacher, and deleting members, contacts, families or batches.',
			{ sql: z.string().min(1).max(20_000), reason: z.string().min(1) },
			(input) => changeSql(claudeUrl, db, actor, input.sql, input.reason)
		);
	}
}
