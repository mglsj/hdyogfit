import { relations, sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { user } from './auth.schema';

const id = () =>
	uuid('id')
		.default(sql`gen_random_uuid()`)
		.primaryKey();
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();
const studioDate = (name: string) => date(name, { mode: 'string' });

// ─── Identity ────────────────────────────────────────────────────────────────

/** App-side facts about a login. A user without a profile has no access. */
export const userProfile = pgTable(
	'user_profile',
	{
		userId: uuid('user_id')
			.primaryKey()
			.references(() => user.id, { onDelete: 'cascade' }),
		role: text('role', { enum: ['owner', 'instructor', 'client'] }).notNull(),
		/** Set only by scripts/superadmin.ts, never in the app. Always an owner with access. */
		superadmin: boolean('superadmin').default(false).notNull(),
		displayName: text('display_name').notNull(),
		/** null until the person picks a language on first visit. */
		locale: text('locale', { enum: ['en', 'hi'] }),
		defaultDashboard: text('default_dashboard', { enum: ['studio', 'finance'] })
			.default('studio')
			.notNull(),
		active: boolean('active').default(true).notNull(),
		createdAt: createdAt()
	},
	(t) => [
		check('user_profile_role', sql`${t.role} in ('owner','instructor','client')`),
		check(
			'user_profile_superadmin',
			sql`not ${t.superadmin} or (${t.role} = 'owner' and ${t.active})`
		)
	]
);

/** Staff-issued invitation, claimed by the first verified login with this email. */
export const invitation = pgTable(
	'invitation',
	{
		id: id(),
		email: text('email').notNull(),
		displayName: text('display_name').notNull(),
		role: text('role', { enum: ['owner', 'instructor', 'client'] }).notNull(),
		invitedBy: uuid('invited_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt(),
		acceptedAt: timestamp('accepted_at', { withTimezone: true }),
		acceptedUserId: uuid('accepted_user_id').references(() => user.id, { onDelete: 'set null' }),
		revokedAt: timestamp('revoked_at', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('invitation_open_email')
			.on(sql`lower(${t.email})`)
			.where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`)
	]
);

/** Members a client invitation will be granted once claimed. */
export const invitationMember = pgTable(
	'invitation_member',
	{
		invitationId: uuid('invitation_id')
			.notNull()
			.references(() => invitation.id, { onDelete: 'cascade' }),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.invitationId, t.memberId] })]
);

/** Explicit read access for a client login. Family grouping never implies this. */
export const memberGrant = pgTable(
	'member_grant',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' }),
		grantedBy: uuid('granted_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.memberId] }),
		index('member_grant_member').on(t.memberId)
	]
);

// ─── People ──────────────────────────────────────────────────────────────────

export const family = pgTable('family', {
	id: id(),
	name: text('name').notNull(),
	createdAt: createdAt()
});

export const member = pgTable(
	'member',
	{
		id: id(),
		familyId: uuid('family_id').references(() => family.id, { onDelete: 'set null' }),
		fullName: text('full_name').notNull(),
		/** Ten digits, or none. Family members may share one number. Kids have only their guardians'. */
		phone: text('phone'),
		/** Whoever signs in with this Google account sees this member. */
		email: text('email'),
		joiningDate: studioDate('joining_date').notNull(),
		category: text('category', { enum: ['junior', 'senior'] }).notNull(),
		defaultBatchId: uuid('default_batch_id').references(() => batch.id, { onDelete: 'set null' }),
		dateOfBirth: studioDate('date_of_birth'),
		gender: text('gender', { enum: ['female', 'male', 'other'] }),
		address: text('address'),
		status: text('status', { enum: ['active', 'inactive'] })
			.default('active')
			.notNull(),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		check('member_category', sql`${t.category} in ('junior','senior')`),
		check(
			'member_kid_contact',
			sql`${t.category} <> 'junior' or (${t.phone} is null and ${t.email} is null)`
		),
		index('member_family').on(t.familyId),
		index('member_batch').on(t.defaultBatchId),
		index('member_name').on(sql`lower(${t.fullName})`)
	]
);

/** Who to call about a member: a kid's guardians, or an adult's emergency contacts. */
export const memberGuardian = pgTable(
	'member_guardian',
	{
		id: id(),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' }),
		/** Set when they are themselves a member; their own record then has their details. */
		guardianMemberId: uuid('guardian_member_id').references(() => member.id, {
			onDelete: 'set null'
		}),
		name: text('name'),
		phone: text('phone'),
		/** Kids' guardians only: whoever signs in with this Google account sees the child. */
		email: text('email'),
		relation: text('relation'),
		/** The first is the one to call and message. */
		position: integer('position').default(0).notNull()
	},
	(t) => [
		index('member_guardian_member').on(t.memberId),
		check(
			'member_guardian_identity',
			sql`${t.guardianMemberId} is not null or ${t.phone} is not null`
		)
	]
);

/** Health and other sensitive notes. Owners only; never on rosters or exports. */
export const memberPrivateNote = pgTable('member_private_note', {
	memberId: uuid('member_id')
		.primaryKey()
		.references(() => member.id, { onDelete: 'cascade' }),
	note: text('note').notNull(),
	updatedBy: uuid('updated_by').references(() => user.id, { onDelete: 'set null' }),
	updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
});

// ─── Products ────────────────────────────────────────────────────────────────

export const pkg = pgTable('package', {
	/** Stable code: senior, junior, junior_siblings, couple, parent_child. */
	id: text('id').primaryKey(),
	nameEn: text('name_en').notNull(),
	nameHi: text('name_hi').notNull(),
	/** Which categories make up the package, e.g. ['senior','junior']. */
	composition: text('composition').array().notNull(),
	sort: integer('sort').default(0).notNull(),
	active: boolean('active').default(true).notNull()
});

/** Prices are never edited in place: a new version starts on a date. */
export const packagePrice = pgTable(
	'package_price',
	{
		id: id(),
		packageId: text('package_id')
			.notNull()
			.references(() => pkg.id),
		effectiveFrom: studioDate('effective_from').notNull(),
		perClassPaise: integer('per_class_paise').notNull(),
		monthlyPaise: integer('monthly_paise').notNull(),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		uniqueIndex('package_price_version').on(t.packageId, t.effectiveFrom),
		check('package_price_positive', sql`${t.perClassPaise} >= 0 and ${t.monthlyPaise} >= 0`)
	]
);

// ─── Scheduling ──────────────────────────────────────────────────────────────

export const batch = pgTable('batch', {
	id: id(),
	name: text('name').notNull(),
	instructorUserId: uuid('instructor_user_id').references(() => user.id, { onDelete: 'set null' }),
	capacity: integer('capacity'),
	eligibility: text('eligibility', { enum: ['all', 'junior', 'senior'] })
		.default('all')
		.notNull(),
	activeFrom: studioDate('active_from').notNull(),
	activeUntil: studioDate('active_until'),
	sort: integer('sort').default(0).notNull(),
	createdAt: createdAt()
});

/** Versioned timetable: the latest version that has started applies. */
export const batchSchedule = pgTable(
	'batch_schedule',
	{
		id: id(),
		batchId: uuid('batch_id')
			.notNull()
			.references(() => batch.id, { onDelete: 'cascade' }),
		effectiveFrom: studioDate('effective_from').notNull(),
		/** ISO weekdays, 1 = Monday … 7 = Sunday. */
		weekdays: integer('weekdays').array().notNull(),
		startTime: text('start_time').notNull(),
		endTime: text('end_time').notNull(),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		uniqueIndex('batch_schedule_version').on(t.batchId, t.effectiveFrom),
		check(
			'batch_schedule_times',
			sql`${t.startTime} ~ '^\\d\\d:\\d\\d$' and ${t.endTime} ~ '^\\d\\d:\\d\\d$'`
		)
	]
);

export const calendarException = pgTable(
	'calendar_exception',
	{
		id: id(),
		date: studioDate('date').notNull(),
		/** null = whole studio. */
		batchId: uuid('batch_id').references(() => batch.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['holiday', 'cancelled', 'rescheduled', 'special'] }).notNull(),
		startTime: text('start_time'),
		endTime: text('end_time'),
		/** A class moved to another day is two rows, no class and extra class, each naming the other's day. */
		otherDate: studioDate('other_date'),
		reason: text('reason'),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		index('calendar_exception_date').on(t.date),
		check(
			'calendar_exception_times',
			sql`${t.kind} not in ('rescheduled','special') or (${t.startTime} is not null and ${t.endTime} is not null)`
		)
	]
);

// ─── Operations ──────────────────────────────────────────────────────────────

export const auditEvent = pgTable(
	'audit_event',
	{
		id: id(),
		actorUserId: uuid('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		action: text('action').notNull(),
		entity: text('entity').notNull(),
		entityId: text('entity_id').notNull(),
		reason: text('reason'),
		data: jsonb('data'),
		/** The API key's name, when Claude did this for them. */
		via: text('via'),
		/** Which key that was: names can repeat, and outlive the key. */
		viaKeyId: text('via_key_id'),
		createdAt: createdAt()
	},
	(t) => [index('audit_event_entity').on(t.entity, t.entityId)]
);

// ─── Memberships ─────────────────────────────────────────────────────────────

/**
 * How a member (or an owner-chosen pair) pays: per class, or monthly. Pairs are always
 * picked explicitly by an owner, never inferred from families.
 */
export const membership = pgTable(
	'membership',
	{
		id: id(),
		kind: text('kind', { enum: ['per_class', 'monthly'] }).notNull(),
		packageId: text('package_id')
			.notNull()
			.references(() => pkg.id),
		/** A negotiated recurring rate (per class or per month) replacing the package price. */
		customRatePaise: integer('custom_rate_paise'),
		/** Monthly only: the day renewals anchor to. A restart sets a new anchor. */
		anchorDate: studioDate('anchor_date'),
		startDate: studioDate('start_date').notNull(),
		endedOn: studioDate('ended_on'),
		/** Who pays its bills (family:<id> or member:<id>), fixed when the plan starts. */
		party: text('party').notNull(),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		check('membership_kind', sql`${t.kind} in ('per_class','monthly')`),
		check('membership_rate', sql`${t.customRatePaise} is null or ${t.customRatePaise} >= 0`),
		check('membership_anchor', sql`${t.kind} <> 'monthly' or ${t.anchorDate} is not null`)
	]
);

export const membershipMember = pgTable(
	'membership_member',
	{
		membershipId: uuid('membership_id')
			.notNull()
			.references(() => membership.id, { onDelete: 'cascade' }),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' })
	},
	(t) => [
		primaryKey({ columns: [t.membershipId, t.memberId] }),
		index('membership_member_member').on(t.memberId)
	]
);

/** A paid month of a monthly membership: covers `from` up to, not including, `to`. */
export const membershipPeriod = pgTable(
	'membership_period',
	{
		id: id(),
		membershipId: uuid('membership_id')
			.notNull()
			.references(() => membership.id, { onDelete: 'cascade' }),
		from: studioDate('from_date').notNull(),
		to: studioDate('to_date').notNull(),
		amountPaise: integer('amount_paise').notNull(),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		uniqueIndex('membership_period_from').on(t.membershipId, t.from),
		check('membership_period_range', sql`${t.from} < ${t.to}`)
	]
);

// ─── Attendance ──────────────────────────────────────────────────────────────

/** One class of one batch on one studio date, created when its roster is first opened. */
export const classSession = pgTable(
	'class_session',
	{
		id: id(),
		batchId: uuid('batch_id')
			.notNull()
			.references(() => batch.id),
		date: studioDate('date').notNull(),
		startTime: text('start_time').notNull(),
		endTime: text('end_time').notNull(),
		status: text('status', { enum: ['open', 'closed', 'cancelled'] })
			.default('open')
			.notNull(),
		closedBy: uuid('closed_by').references(() => user.id, { onDelete: 'set null' }),
		closedAt: timestamp('closed_at', { withTimezone: true }),
		createdAt: createdAt()
	},
	(t) => [uniqueIndex('class_session_batch_date').on(t.batchId, t.date)]
);

/**
 * At most one attendance per member per studio date, across all batches. `version`
 * rises with every change so devices can tell when they acted on stale data.
 */
export const attendance = pgTable(
	'attendance',
	{
		id: id(),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' }),
		date: studioDate('date').notNull(),
		sessionId: uuid('session_id')
			.notNull()
			.references(() => classSession.id),
		status: text('status', { enum: ['present', 'absent'] }).notNull(),
		version: integer('version').default(1).notNull(),
		updatedBy: uuid('updated_by').references(() => user.id, { onDelete: 'set null' }),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(t) => [
		uniqueIndex('attendance_member_date').on(t.memberId, t.date),
		index('attendance_session').on(t.sessionId)
	]
);

/**
 * Whether a class's teacher came, marked by an owner, and who took it instead. It keeps whose
 * class it was, so changing the batch's teacher later doesn't rewrite it. No row: not marked.
 */
export const classTeacher = pgTable(
	'class_teacher',
	{
		batchId: uuid('batch_id')
			.notNull()
			.references(() => batch.id, { onDelete: 'cascade' }),
		date: studioDate('date').notNull(),
		teacherUserId: uuid('teacher_user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		status: text('status', { enum: ['present', 'absent'] }).notNull(),
		/** Who took the class while its teacher was away. */
		standInUserId: uuid('stand_in_user_id').references(() => user.id, { onDelete: 'set null' }),
		markedBy: uuid('marked_by').references(() => user.id, { onDelete: 'set null' }),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(t) => [
		primaryKey({ columns: [t.batchId, t.date] }),
		index('class_teacher_teacher').on(t.teacherUserId, t.date),
		index('class_teacher_stand_in').on(t.standInUserId),
		check('class_teacher_status', sql`${t.status} in ('present','absent')`),
		check(
			'class_teacher_stand_in',
			sql`${t.standInUserId} is null or (${t.status} = 'absent' and ${t.standInUserId} <> ${t.teacherUserId})`
		)
	]
);

/** Every mark/undo a device sent, by its own id, so retries are answered, not repeated. */
export const attendanceOp = pgTable('attendance_op', {
	opId: uuid('op_id').primaryKey(),
	memberId: uuid('member_id').notNull(),
	sessionId: uuid('session_id').notNull(),
	intended: text('intended', { enum: ['present', 'absent'] }).notNull(),
	result: text('result', { enum: ['applied', 'unchanged', 'review', 'rejected'] }).notNull(),
	detail: text('detail'),
	submittedBy: uuid('submitted_by').references(() => user.id, { onDelete: 'set null' }),
	createdAt: createdAt()
});

/** Marks that couldn't be applied safely and wait for an owner. */
export const attendanceReview = pgTable(
	'attendance_review',
	{
		id: id(),
		opId: uuid('op_id')
			.notNull()
			.references(() => attendanceOp.opId),
		reason: text('reason').notNull(),
		status: text('status', { enum: ['open', 'resolved'] })
			.default('open')
			.notNull(),
		resolvedBy: uuid('resolved_by').references(() => user.id, { onDelete: 'set null' }),
		resolvedAt: timestamp('resolved_at', { withTimezone: true }),
		createdAt: createdAt()
	},
	(t) => [uniqueIndex('attendance_review_op').on(t.opId)]
);

// ─── Charges (posted to the ledger in gate 4) ────────────────────────────────

/**
 * Money a membership owes, only ever written by the server. Daily charges are deltas:
 * their sum for a membership and date is what that day costs.
 */
export const charge = pgTable(
	'charge',
	{
		id: id(),
		membershipId: uuid('membership_id')
			.notNull()
			.references(() => membership.id),
		date: studioDate('date').notNull(),
		kind: text('kind', { enum: ['day', 'visit', 'month'] }).notNull(),
		/** The bill this charge is a line of. */
		billId: uuid('bill_id')
			.notNull()
			.references(() => bill.id),
		amountPaise: integer('amount_paise').notNull(),
		note: text('note'),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		index('charge_membership_date').on(t.membershipId, t.date),
		index('charge_bill').on(t.billId)
	]
);

// ─── Accounting ──────────────────────────────────────────────────────────────

/**
 * The chart of accounts. Core accounts have fixed codes (cash, bank, receivables,
 * fee_income, customer_advances, opening_equity); owners get capital:<userId> and
 * drawings:<userId>; expense categories are expense:<slug>.
 */
export const ledgerAccount = pgTable('ledger_account', {
	id: id(),
	code: text('code').notNull().unique(),
	nameEn: text('name_en').notNull(),
	nameHi: text('name_hi').notNull(),
	kind: text('kind', { enum: ['asset', 'liability', 'equity', 'income', 'expense'] }).notNull(),
	ownerUserId: uuid('owner_user_id').references(() => user.id),
	active: boolean('active').default(true).notNull(),
	createdAt: createdAt()
});

/** A balanced double entry, linked to what caused it. Corrections reverse, never edit. */
export const journal = pgTable(
	'journal',
	{
		id: id(),
		postingDate: studioDate('posting_date').notNull(),
		kind: text('kind').notNull(),
		sourceType: text('source_type').notNull(),
		sourceId: text('source_id').notNull(),
		memo: text('memo'),
		reversesId: uuid('reverses_id'),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		index('journal_posting_date').on(t.postingDate),
		index('journal_source').on(t.sourceType, t.sourceId)
	]
);

/** One side of a journal. `party` (family:<id> or member:<id>) keeps who owes or is owed. */
export const journalLine = pgTable(
	'journal_line',
	{
		id: id(),
		journalId: uuid('journal_id')
			.notNull()
			.references(() => journal.id),
		accountId: uuid('account_id')
			.notNull()
			.references(() => ledgerAccount.id),
		party: text('party'),
		debitPaise: integer('debit_paise').default(0).notNull(),
		creditPaise: integer('credit_paise').default(0).notNull()
	},
	(t) => [
		index('journal_line_journal').on(t.journalId),
		index('journal_line_account_party').on(t.accountId, t.party),
		check(
			'journal_line_one_side',
			sql`${t.debitPaise} >= 0 and ${t.creditPaise} >= 0 and (${t.debitPaise} = 0) <> (${t.creditPaise} = 0)`
		)
	]
);

/** Next number per document type and financial year. Numbers are never reused. */
export const documentSequence = pgTable(
	'document_sequence',
	{
		type: text('type', { enum: ['bill', 'receipt'] }).notNull(),
		financialYear: text('financial_year').notNull(),
		last: integer('last').notNull()
	},
	(t) => [primaryKey({ columns: [t.type, t.financialYear] })]
);

/** A calendar month an owner has locked. Reopening deletes the row (and is audited). */
export const periodLock = pgTable('period_lock', {
	month: text('month').primaryKey(),
	lockedBy: uuid('locked_by').references(() => user.id, { onDelete: 'set null' }),
	lockedAt: createdAt()
});

/**
 * What a membership owes for one class day, one paid month or one visit. Its charges are
 * its lines; numbers and the snapshot are fixed when it is first issued.
 */
export const bill = pgTable(
	'bill',
	{
		id: id(),
		/** day:<membership>:<date>, month:<period id>, visit:<membership>:<member>:<date>. */
		key: text('key').notNull().unique(),
		number: text('number').notNull().unique(),
		membershipId: uuid('membership_id')
			.notNull()
			.references(() => membership.id),
		kind: text('kind', { enum: ['day', 'visit', 'month'] }).notNull(),
		serviceFrom: studioDate('service_from').notNull(),
		serviceTo: studioDate('service_to').notNull(),
		issuedOn: studioDate('issued_on').notNull(),
		party: text('party').notNull(),
		snapshot: jsonb('snapshot').notNull(),
		createdAt: createdAt()
	},
	(t) => [index('bill_party_date').on(t.party, t.serviceFrom)]
);

/** Money received, with its receipt. Voiding keeps the number and reverses the entries. */
export const payment = pgTable(
	'payment',
	{
		id: id(),
		/** Made by the owner's device, so a retried save returns the same receipt. */
		opId: uuid('op_id').notNull().unique(),
		receiptNumber: text('receipt_number').notNull().unique(),
		party: text('party').notNull(),
		receivedOn: studioDate('received_on').notNull(),
		totalPaise: integer('total_paise').notNull(),
		note: text('note'),
		snapshot: jsonb('snapshot').notNull(),
		journalId: uuid('journal_id').references(() => journal.id),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt(),
		voidedAt: timestamp('voided_at', { withTimezone: true }),
		voidedBy: uuid('voided_by').references(() => user.id, { onDelete: 'set null' }),
		voidReason: text('void_reason'),
		/** The corrected receipt that took this one's place, when the payment was edited. */
		replacedById: uuid('replaced_by_id')
	},
	(t) => [
		index('payment_party').on(t.party, t.receivedOn),
		check('payment_total', sql`${t.totalPaise} > 0`)
	]
);

export const paymentLeg = pgTable('payment_leg', {
	id: id(),
	paymentId: uuid('payment_id')
		.notNull()
		.references(() => payment.id),
	method: text('method', { enum: ['cash', 'upi'] }).notNull(),
	amountPaise: integer('amount_paise').notNull()
});

/**
 * Money settled against a bill: from a payment, from credit, or released back to credit
 * when a bill went down after it was paid (a negative row).
 */
export const allocation = pgTable(
	'allocation',
	{
		id: id(),
		billId: uuid('bill_id')
			.notNull()
			.references(() => bill.id),
		paymentId: uuid('payment_id').references(() => payment.id),
		source: text('source', { enum: ['payment', 'credit', 'release', 'void'] }).notNull(),
		amountPaise: integer('amount_paise').notNull(),
		journalId: uuid('journal_id').references(() => journal.id),
		createdAt: createdAt()
	},
	(t) => [index('allocation_bill').on(t.billId), index('allocation_payment').on(t.paymentId)]
);

export const expense = pgTable(
	'expense',
	{
		id: id(),
		/** Made by the owner's device, so a retried save doesn't record it twice. */
		opId: uuid('op_id').unique(),
		spentOn: studioDate('spent_on').notNull(),
		accountId: uuid('account_id')
			.notNull()
			.references(() => ledgerAccount.id),
		amountPaise: integer('amount_paise').notNull(),
		method: text('method', { enum: ['cash', 'bank'] }).notNull(),
		payee: text('payee'),
		note: text('note'),
		reminderId: uuid('reminder_id').references(() => expenseReminder.id),
		/** A teacher's pay: whose it is, and the month it is for (YYYY-MM). */
		teacherUserId: uuid('teacher_user_id').references(() => user.id, { onDelete: 'set null' }),
		forMonth: text('for_month'),
		journalId: uuid('journal_id').references(() => journal.id),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt(),
		reversedAt: timestamp('reversed_at', { withTimezone: true }),
		reverseReason: text('reverse_reason')
	},
	(t) => [
		index('expense_spent_on').on(t.spentOn),
		index('expense_teacher').on(t.teacherUserId),
		check('expense_amount', sql`${t.amountPaise} > 0`),
		check('expense_teacher_month', sql`${t.teacherUserId} is null or ${t.forMonth} is not null`)
	]
);

/** A bill that comes every month (rent, electricity): shown until recorded that month. */
export const expenseReminder = pgTable('expense_reminder', {
	id: id(),
	accountId: uuid('account_id')
		.notNull()
		.references(() => ledgerAccount.id),
	title: text('title').notNull(),
	amountPaise: integer('amount_paise'),
	dayOfMonth: integer('day_of_month').notNull(),
	active: boolean('active').default(true).notNull(),
	createdAt: createdAt()
});

/** Owner money in and out (capital and drawings), cash deposits and opening balances. */
export const moneyMovement = pgTable(
	'money_movement',
	{
		id: id(),
		/** Made by the owner's device, so a retried save doesn't move money twice. */
		opId: uuid('op_id').unique(),
		kind: text('kind', {
			enum: ['investment', 'withdrawal', 'deposit', 'cash_withdrawal', 'opening', 'refund']
		}).notNull(),
		movedOn: studioDate('moved_on').notNull(),
		amountPaise: integer('amount_paise').notNull(),
		method: text('method', { enum: ['cash', 'bank'] }),
		ownerUserId: uuid('owner_user_id').references(() => user.id),
		party: text('party'),
		note: text('note'),
		journalId: uuid('journal_id').references(() => journal.id),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [check('money_movement_amount', sql`${t.amountPaise} > 0`)]
);

/**
 * Which notifications each person has already seen. Notifications themselves are worked out
 * from current data each time; a changed one (a new amount due) has a new key and shows again.
 */
export const notificationSeen = pgTable(
	'notification_seen',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		seenAt: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.key] })]
);

/** Studio details printed on documents (name, address, UPI id for the QR). */
export const studioSetting = pgTable('studio_setting', {
	key: text('key').primaryKey(),
	value: text('value').notNull()
});

/**
 * Attendance that no plan pays for, waiting for an owner's decision: a visit on an expired
 * monthly membership, or (with no membership) by someone who has no plan on that day.
 */
export const renewalReview = pgTable(
	'renewal_review',
	{
		id: id(),
		membershipId: uuid('membership_id').references(() => membership.id, { onDelete: 'cascade' }),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' }),
		date: studioDate('date').notNull(),
		status: text('status', { enum: ['open', 'resolved'] })
			.default('open')
			.notNull(),
		decision: text('decision', {
			enum: ['renew_from_expiry', 'restart', 'charge_once', 'waive', 'withdrawn', 'planned']
		}),
		reason: text('reason'),
		decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
		decidedAt: timestamp('decided_at', { withTimezone: true }),
		createdAt: createdAt()
	},
	(t) => [
		uniqueIndex('renewal_review_visit').on(t.membershipId, t.memberId, t.date),
		uniqueIndex('renewal_review_no_plan')
			.on(t.memberId, t.date)
			.where(sql`${t.membershipId} is null`)
	]
);

// ─── Relations ───────────────────────────────────────────────────────────────

export const membershipRelations = relations(membership, ({ one, many }) => ({
	package: one(pkg, { fields: [membership.packageId], references: [pkg.id] }),
	members: many(membershipMember),
	periods: many(membershipPeriod)
}));

export const membershipMemberRelations = relations(membershipMember, ({ one }) => ({
	membership: one(membership, {
		fields: [membershipMember.membershipId],
		references: [membership.id]
	}),
	member: one(member, { fields: [membershipMember.memberId], references: [member.id] })
}));

export const membershipPeriodRelations = relations(membershipPeriod, ({ one }) => ({
	membership: one(membership, {
		fields: [membershipPeriod.membershipId],
		references: [membership.id]
	})
}));

export const familyRelations = relations(family, ({ many }) => ({ members: many(member) }));

export const memberRelations = relations(member, ({ one, many }) => ({
	family: one(family, { fields: [member.familyId], references: [family.id] }),
	defaultBatch: one(batch, { fields: [member.defaultBatchId], references: [batch.id] }),
	guardians: many(memberGuardian, { relationName: 'ward' })
}));

export const memberGuardianRelations = relations(memberGuardian, ({ one }) => ({
	member: one(member, {
		fields: [memberGuardian.memberId],
		references: [member.id],
		relationName: 'ward'
	}),
	guardianMember: one(member, {
		fields: [memberGuardian.guardianMemberId],
		references: [member.id]
	})
}));

export const batchRelations = relations(batch, ({ many }) => ({ schedules: many(batchSchedule) }));

export const batchScheduleRelations = relations(batchSchedule, ({ one }) => ({
	batch: one(batch, { fields: [batchSchedule.batchId], references: [batch.id] })
}));

export const packageRelations = relations(pkg, ({ many }) => ({ prices: many(packagePrice) }));

export const packagePriceRelations = relations(packagePrice, ({ one }) => ({
	package: one(pkg, { fields: [packagePrice.packageId], references: [pkg.id] })
}));

export * from './auth.schema';

/** A notice owners post for everyone: closures, events, reminders. Shown between its dates. */
export const announcement = pgTable(
	'announcement',
	{
		id: id(),
		title: text('title').notNull(),
		body: text('body'),
		startsOn: studioDate('starts_on').notNull(),
		/** Last day it shows; null keeps it up until removed. */
		endsOn: studioDate('ends_on'),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		index('announcement_dates').on(t.startsOn, t.endsOn),
		check('announcement_dates_order', sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`)
	]
);

/** One upload of the Excel ledger: its fingerprint and the records read from it. */
export const importRun = pgTable('import_run', {
	id: id(),
	fileName: text('file_name').notNull(),
	/** SHA-256 of the file, so the same workbook is recognised. */
	fingerprint: text('fingerprint').notNull(),
	/** The records read from the workbook (src/lib/import/ledger.ts LedgerData). */
	data: jsonb('data').notNull(),
	/** The default batches chosen for new juniors and seniors. */
	settings: jsonb('settings').notNull().default({}),
	/** Records that could not be made, by key, with the reason. */
	failures: jsonb('failures').notNull().default({}),
	createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
	createdAt: createdAt(),
	appliedAt: timestamp('applied_at', { withTimezone: true })
});

/** Every non-empty row of every sheet as uploaded, so each record can be traced to its source. */
export const importRow = pgTable(
	'import_row',
	{
		id: id(),
		runId: uuid('run_id')
			.notNull()
			.references(() => importRun.id, { onDelete: 'cascade' }),
		sheet: text('sheet').notNull(),
		row: integer('row').notNull(),
		values: jsonb('values').notNull()
	},
	(t) => [uniqueIndex('import_row_source').on(t.runId, t.sheet, t.row)]
);

/** The owners' answer to an import question, kept for every later upload. */
export const importDecision = pgTable('import_decision', {
	key: text('key').primaryKey(),
	choice: text('choice').notNull(),
	target: text('target'),
	decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
	decidedAt: createdAt()
});

/** What an imported record became, so importing again never makes it twice. */
export const importLink = pgTable('import_link', {
	key: text('key').primaryKey(),
	entity: text('entity').notNull(),
	entityId: uuid('entity_id').notNull(),
	runId: uuid('run_id').references(() => importRun.id, { onDelete: 'set null' }),
	createdAt: createdAt()
});
