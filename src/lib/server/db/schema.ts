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
		displayName: text('display_name').notNull(),
		/** null until the person picks a language on first visit. */
		locale: text('locale', { enum: ['en', 'hi'] }),
		defaultDashboard: text('default_dashboard', { enum: ['studio', 'finance'] })
			.default('studio')
			.notNull(),
		active: boolean('active').default(true).notNull(),
		createdAt: createdAt()
	},
	(t) => [check('user_profile_role', sql`${t.role} in ('owner','instructor','client')`)]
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
		/** +91XXXXXXXXXX. Family members may share one number. */
		phone: text('phone').notNull(),
		email: text('email'),
		joiningDate: studioDate('joining_date').notNull(),
		category: text('category', { enum: ['junior', 'senior'] }).notNull(),
		defaultBatchId: uuid('default_batch_id').references(() => batch.id, { onDelete: 'set null' }),
		dateOfBirth: studioDate('date_of_birth'),
		gender: text('gender', { enum: ['female', 'male', 'other'] }),
		address: text('address'),
		emergencyName: text('emergency_name'),
		emergencyPhone: text('emergency_phone'),
		status: text('status', { enum: ['active', 'inactive'] })
			.default('active')
			.notNull(),
		createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(t) => [
		check('member_category', sql`${t.category} in ('junior','senior')`),
		index('member_family').on(t.familyId),
		index('member_batch').on(t.defaultBatchId),
		index('member_name').on(sql`lower(${t.fullName})`)
	]
);

export const memberGuardian = pgTable(
	'member_guardian',
	{
		id: id(),
		memberId: uuid('member_id')
			.notNull()
			.references(() => member.id, { onDelete: 'cascade' }),
		/** Set when the guardian is themselves a member. */
		guardianMemberId: uuid('guardian_member_id').references(() => member.id, {
			onDelete: 'set null'
		}),
		name: text('name'),
		phone: text('phone'),
		relation: text('relation')
	},
	(t) => [
		index('member_guardian_member').on(t.memberId),
		check(
			'member_guardian_identity',
			sql`${t.guardianMemberId} is not null or (${t.name} is not null and ${t.phone} is not null)`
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
		createdAt: createdAt()
	},
	(t) => [index('audit_event_entity').on(t.entity, t.entityId)]
);

// ─── Relations ───────────────────────────────────────────────────────────────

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
