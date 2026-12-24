import { createHash } from 'node:crypto';
import { and, asc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	allocation,
	bill,
	charge,
	batch,
	family,
	member,
	memberGuardian,
	memberPrivateNote
} from '../db/schema';
import { studioToday, type StudioDate } from '#lib/domain/calendar.ts';
import {
	ageOn,
	memberIssues,
	missingDetails,
	normalizePhone,
	recordChecks,
	type Category,
	type GuardianDraft
} from '#lib/domain/members.ts';
import { can, type Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { hasPhoneLike } from './contacts';
import { authorize, ForbiddenError, RuleError } from './errors';

export type FamilyChoice =
	{ kind: 'none' } | { kind: 'existing'; familyId: string } | { kind: 'new'; name: string };

export type RegisterMemberInput = {
	fullName: string;
	phone?: string | null;
	joiningDate: StudioDate;
	category: Category;
	defaultBatchId: string;
	family: FamilyChoice;
	guardians: GuardianDraft[];
	email?: string | null;
	dateOfBirth?: StudioDate | null;
	gender?: 'female' | 'male' | 'other' | null;
	address?: string | null;
	/** Health and other sensitive notes. Owners only. */
	privateNote?: string | null;
	/** Why an existing record changed, kept in the audit log. */
	reason?: string | null;
};

/** Whether the actor may open this member's page. */
const canSee = (actor: Actor, target: { id: string; defaultBatchId: string | null }) =>
	can(actor, 'member.view', { memberId: target.id, defaultBatchId: target.defaultBatchId });

/** SQL condition limiting members to those whose whole record the actor may see. */
export function visibleMembers(actor: Actor): SQL | undefined {
	switch (actor.role) {
		case 'owner':
			return undefined;
		case 'instructor':
			// Teachers get part of a record: see membersOfTeacher and getMember.
			return sql`false`;
		case 'client':
			return actor.memberIds.length ? inArray(member.id, actor.memberIds) : sql`false`;
	}
}

const blankToNull = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

/**
 * Server-side rules for a member record. `selfId` is the member being edited, if any.
 * Everything a non-owner links to (batch, family, guardian) must be inside their scope.
 */
async function validate(tx: Db, actor: Actor, input: RegisterMemberInput, selfId?: string) {
	const [issue] = memberIssues(input);
	if (issue) throw new RuleError(issue.code, issue.field);

	const [chosen] = await tx.select().from(batch).where(eq(batch.id, input.defaultBatchId));
	if (!chosen) throw new RuleError('required', 'defaultBatchId');
	if (chosen.eligibility !== 'all' && chosen.eligibility !== input.category) {
		throw new RuleError('batch_not_eligible', 'defaultBatchId');
	}
	if (selfId && input.category === 'junior') {
		// Kids have no number or email, so whoever depends on this one would lose theirs.
		const [ward] = await tx
			.select({ id: memberGuardian.memberId })
			.from(memberGuardian)
			.where(eq(memberGuardian.guardianMemberId, selfId))
			.limit(1);
		if (ward) throw new RuleError('still_a_guardian', 'category');
	}

	for (const guardian of input.guardians) {
		if (!guardian.guardianMemberId) continue;
		const [linked] = await tx
			.select({ id: member.id, category: member.category, defaultBatchId: member.defaultBatchId })
			.from(member)
			.where(eq(member.id, guardian.guardianMemberId));
		const eligible =
			linked && linked.id !== selfId && linked.category === 'senior' && canSee(actor, linked);
		if (!eligible) throw new RuleError('guardian_not_eligible', 'guardians');
	}

	if (input.family.kind === 'existing') {
		// Owners may use any family; others only one that already includes someone they can see.
		const [found] = await tx
			.select({ id: family.id })
			.from(family)
			.leftJoin(member, eq(member.familyId, family.id))
			.where(and(eq(family.id, input.family.familyId), visibleMembers(actor)))
			.limit(1);
		if (!found) throw new RuleError('family_not_found', 'familyId');
	}
}

type LetsIn = Pick<RegisterMemberInput, 'category' | 'email'> & {
	guardians: Pick<GuardianDraft, 'guardianMemberId' | 'email'>[];
};

/** Who can sign in and see this person (see reachedBy): their own email, or a kid's guardians. */
function letIn({ category, email, guardians }: LetsIn) {
	const people = category === 'junior' ? guardians : [{ guardianMemberId: null, email }];
	return people
		.map((p) => [p.guardianMemberId || null, blankToNull(p.email)?.toLowerCase() ?? null])
		.map(([linked, address]) => (linked ? { linked } : { address }))
		.filter((p) => p.linked || p.address)
		.map((p) => JSON.stringify(p))
		.sort();
}

/** Saved emails and linked guardians give access, so an API key can't change them. */
function keepSignIns(actor: Actor, before: LetsIn | null, after: LetsIn) {
	if (can(actor, 'access.manage')) return;
	const [was, is] = [before ? letIn(before) : [], letIn(after)];
	if (JSON.stringify(was) !== JSON.stringify(is)) throw new RuleError('sign_in_closed');
}

/**
 * A contact who is a member keeps their details on their own record, and an adult's contact has
 * no email (see writeGuardians). The app's form doesn't ask for those; Claude is told instead.
 */
function keepAllOfContacts(actor: Actor, { category, guardians }: RegisterMemberInput) {
	if (!actor.via) return;
	const lost = guardians.some((g) =>
		g.guardianMemberId
			? [g.name, g.phone, g.email].some((detail) => detail?.trim())
			: category !== 'junior' && g.email?.trim()
	);
	if (lost) throw new RuleError('contact_not_kept', 'guardians');
}

async function resolveFamily(tx: Db, choice: FamilyChoice): Promise<string | null> {
	if (choice.kind === 'none') return null;
	if (choice.kind === 'existing') return choice.familyId;
	if (!choice.name.trim()) throw new RuleError('required', 'family');
	const [created] = await tx
		.insert(family)
		.values({ name: choice.name.trim() })
		.returning({ id: family.id });
	return created.id;
}

function memberValues(input: RegisterMemberInput, familyId: string | null) {
	return {
		familyId,
		fullName: input.fullName.trim(),
		phone: input.phone?.trim() ? normalizePhone(input.phone) : null,
		email: blankToNull(input.email)?.toLowerCase() ?? null,
		joiningDate: input.joiningDate,
		category: input.category,
		defaultBatchId: input.defaultBatchId,
		dateOfBirth: input.dateOfBirth || null,
		gender: input.gender ?? null,
		address: blankToNull(input.address)
	};
}

async function writeGuardians(
	tx: Db,
	memberId: string,
	{ category, guardians }: Pick<RegisterMemberInput, 'category' | 'guardians'>
) {
	await tx.delete(memberGuardian).where(eq(memberGuardian.memberId, memberId));
	if (guardians.length === 0) return;
	await tx.insert(memberGuardian).values(
		guardians.map((g, position) => ({
			memberId,
			guardianMemberId: g.guardianMemberId || null,
			// A guardian who is a member keeps their details on their own record.
			name: g.guardianMemberId ? null : blankToNull(g.name),
			phone: !g.guardianMemberId && g.phone?.trim() ? normalizePhone(g.phone) : null,
			// Only a kid's guardians can sign in to see them, so nobody else's email is kept.
			email:
				g.guardianMemberId || category !== 'junior'
					? null
					: (blankToNull(g.email)?.toLowerCase() ?? null),
			position,
			relation: blankToNull(g.relation)
		}))
	);
}

async function writePrivateNote(
	tx: Db,
	actor: Actor,
	memberId: string,
	note: string | null | undefined
) {
	if (note === undefined) return;
	const text = note?.trim();
	if (!text) {
		await tx.delete(memberPrivateNote).where(eq(memberPrivateNote.memberId, memberId));
		return;
	}
	await tx
		.insert(memberPrivateNote)
		.values({ memberId, note: text, updatedBy: actor.userId })
		.onConflictDoUpdate({
			target: memberPrivateNote.memberId,
			set: { note: text, updatedBy: actor.userId, updatedAt: new Date() }
		});
}

export async function registerMember(database: Database, actor: Actor, input: RegisterMemberInput) {
	authorize(actor, 'member.register');
	if (input.privateNote?.trim() && !can(actor, 'member.edit')) {
		throw new ForbiddenError('member.privateNotes');
	}
	keepAllOfContacts(actor, input);
	keepSignIns(actor, null, input);
	return database.transaction(async (tx) => {
		await validate(tx, actor, input);
		const familyId = await resolveFamily(tx, input.family);
		const [created] = await tx
			.insert(member)
			.values({ ...memberValues(input, familyId), createdBy: actor.userId })
			.returning({ id: member.id });
		await writeGuardians(tx, created.id, input);
		await writePrivateNote(tx, actor, created.id, input.privateNote);
		await audit(tx, actor, { action: 'member.register', entity: 'member', entityId: created.id });
		return created;
	});
}

/**
 * Saves the whole record as the form shows it. `seen` is the revision the form was opened with:
 * if anyone has changed the record since, nothing is saved, so an old form can't bring back a
 * removed guardian (who could then sign in) or an earlier health note.
 */
export const updateMember = (
	database: Database,
	actor: Actor,
	id: string,
	input: RegisterMemberInput,
	seen?: string
) =>
	saveMember(database, actor, id, (now, revision) => {
		if (seen !== undefined && seen !== revision) throw new RuleError('record_changed');
		return input;
	});

/** Changes only what is given. The rest stays as it is, even if someone has just changed it. */
export const editMember = (
	database: Database,
	actor: Actor,
	id: string,
	{ reason, ...edits }: Partial<Omit<RegisterMemberInput, 'family' | 'privateNote'>>
) =>
	saveMember(database, actor, id, ({ familyId, defaultBatchId, guardians, ...now }) => {
		const batchId = edits.defaultBatchId ?? defaultBatchId;
		if (!batchId) throw new RuleError('batch_required', 'defaultBatchId');
		const given = Object.fromEntries(
			Object.entries(edits).filter(([, value]) => value !== undefined)
		);
		return {
			...now,
			guardians,
			family: familyId ? { kind: 'existing', familyId } : { kind: 'none' },
			...given,
			defaultBatchId: batchId,
			reason
		};
	});

type SavedMember = typeof member.$inferSelect & {
	guardians: (typeof memberGuardian.$inferSelect)[];
};

/** A fingerprint of everything the edit form saves, to notice a change made in between. */
function revisionOf(saved: SavedMember, privateNote: string | null) {
	const contents = [
		saved.fullName,
		saved.phone,
		saved.email,
		saved.joiningDate,
		saved.category,
		saved.defaultBatchId,
		saved.familyId,
		saved.dateOfBirth,
		saved.gender,
		saved.address,
		saved.guardians.map((g) => [g.guardianMemberId, g.name, g.phone, g.email, g.relation]),
		privateNote
	];
	return createHash('sha256').update(JSON.stringify(contents)).digest('hex');
}

async function privateNoteOf(db: Db, memberId: string) {
	const [found] = await db
		.select({ note: memberPrivateNote.note })
		.from(memberPrivateNote)
		.where(eq(memberPrivateNote.memberId, memberId));
	return found?.note ?? null;
}

async function saveMember(
	database: Database,
	actor: Actor,
	id: string,
	change: (now: SavedMember, revision: string) => RegisterMemberInput
) {
	authorize(actor, 'member.edit');
	await database.transaction(async (tx) => {
		// Locked before reading, so two people saving at once go one after the other.
		await tx.select({ id: member.id }).from(member).where(eq(member.id, id)).for('update');
		const existing = await tx.query.member.findFirst({
			with: { guardians: { orderBy: asc(memberGuardian.position) } },
			where: eq(member.id, id)
		});
		if (!existing) throw new RuleError('not_found');
		const input = change(existing, revisionOf(existing, await privateNoteOf(tx, id)));
		if (input.guardians !== existing.guardians) keepAllOfContacts(actor, input);
		keepSignIns(actor, existing, input);
		await validate(tx, actor, input, id);
		const familyId = await resolveFamily(tx, input.family);
		await tx.update(member).set(memberValues(input, familyId)).where(eq(member.id, id));
		// Contacts nobody touched keep their rows, and whatever else is being changed on them.
		if (input.guardians !== existing.guardians || input.category !== existing.category)
			await writeGuardians(tx, id, input);
		await writePrivateNote(tx, actor, id, input.privateNote);
		await audit(tx, actor, {
			action: 'member.update',
			entity: 'member',
			entityId: id,
			reason: blankToNull(input.reason)
		});
	});
}

export async function setMemberStatus(
	database: Database,
	actor: Actor,
	id: string,
	status: 'active' | 'inactive',
	reason?: string | null
) {
	authorize(actor, 'member.edit');
	await database.transaction(async (tx) => {
		const [changed] = await tx
			.update(member)
			.set({ status })
			.where(eq(member.id, id))
			.returning({ id: member.id });
		if (!changed) throw new RuleError('not_found');
		await audit(tx, actor, {
			action: `member.${status}`,
			entity: 'member',
			entityId: id,
			reason: blankToNull(reason)
		});
	});
}

export async function listMembers(
	db: Db,
	actor: Actor,
	filter: {
		search?: string;
		batchId?: string;
		category?: Category;
		familyId?: string;
		status?: 'active' | 'inactive' | 'all';
		gender?: NonNullable<RegisterMemberInput['gender']>;
		/** Only people with fees still due on bills whose month has started by this day. */
		due?: StudioDate;
	}
) {
	const conditions: (SQL | undefined)[] = [visibleMembers(actor)];
	if (filter.status && filter.status !== 'all') conditions.push(eq(member.status, filter.status));
	if (filter.gender) conditions.push(eq(member.gender, filter.gender));
	if (filter.due) {
		// Match openBills per bill. Aggregate separately so multiple payments never multiply charges.
		conditions.push(sql`exists (
			select 1 from ${bill}
			where ${bill.party} = coalesce('family:' || ${member.familyId}, 'member:' || ${member.id})
			and ${bill.serviceFrom} <= ${filter.due}
			and coalesce((select sum(${charge.amountPaise}) from ${charge} where ${charge.billId} = ${bill.id}), 0)
			> coalesce((select sum(${allocation.amountPaise}) from ${allocation} where ${allocation.billId} = ${bill.id}), 0)
		)`);
	}
	const search = filter.search?.trim();
	if (search) {
		const digits = search.replace(/\D/g, '');
		conditions.push(
			or(
				ilike(member.fullName, `%${search}%`),
				digits.length >= 3 ? hasPhoneLike(digits) : undefined
			)
		);
	}
	if (filter.batchId) conditions.push(eq(member.defaultBatchId, filter.batchId));
	if (filter.category) conditions.push(eq(member.category, filter.category));
	if (filter.familyId) conditions.push(eq(member.familyId, filter.familyId));
	return selectMembers(db, and(...conditions));
}

/** The people a staff member's home page is about: everyone, or a teacher's own batches. */
export async function membersForHome(db: Db, actor: Actor) {
	if (actor.role !== 'instructor') return listMembers(db, actor, { status: 'active' });
	if (!actor.batchIds.length) return [];
	return selectMembers(
		db,
		and(eq(member.status, 'active'), inArray(member.defaultBatchId, actor.batchIds))
	);
}

/** A teacher's own batches, with only what their list shows: no phones, families or fees. */
export async function membersOfTeacher(
	db: Db,
	actor: Actor,
	filter: { search?: string; status: 'active' | 'inactive' }
) {
	authorize(actor, 'member.browse');
	if (!actor.batchIds.length) return [];
	const search = filter.search?.trim();
	const rows = await selectMembers(
		db,
		and(
			inArray(member.defaultBatchId, actor.batchIds),
			eq(member.status, filter.status),
			search ? ilike(member.fullName, `%${search}%`) : undefined
		)
	);
	return rows.map(({ id, fullName, category, gender, status, batchName }) => ({
		id,
		fullName,
		category,
		gender,
		status,
		batchName
	}));
}

function selectMembers(db: Db, where: SQL | undefined) {
	return db
		.select({
			id: member.id,
			fullName: member.fullName,
			phone: member.phone,
			category: member.category,
			gender: member.gender,
			status: member.status,
			dateOfBirth: member.dateOfBirth,
			joinedOn: member.joiningDate,
			familyId: member.familyId,
			familyName: family.name,
			batchId: member.defaultBatchId,
			batchName: batch.name
		})
		.from(member)
		.leftJoin(family, eq(family.id, member.familyId))
		.leftJoin(batch, eq(batch.id, member.defaultBatchId))
		.where(where)
		.orderBy(asc(sql`lower(${member.fullName})`));
}

/** Everyone with something to fill in or that looks wrong, and what. */
export async function listMissingDetails(
	db: Db,
	actor: Actor,
	filter: { status: 'active' | 'inactive'; today: StudioDate }
) {
	authorize(actor, 'member.edit');
	// Everyone, whatever their status: a mistake often shows only next to someone else's record.
	const everyone = (
		await db.query.member.findMany({
			orderBy: asc(sql`lower(${member.fullName})`),
			with: {
				guardians: {
					orderBy: asc(memberGuardian.position),
					with: { guardianMember: { columns: { fullName: true, phone: true, email: true } } }
				}
			}
		})
	).map((person) => ({
		...person,
		guardians: person.guardians.map(({ guardianMember, ...typed }) => ({
			memberId: typed.guardianMemberId,
			name: guardianMember ? guardianMember.fullName : typed.name,
			phone: guardianMember ? guardianMember.phone : typed.phone,
			email: guardianMember ? guardianMember.email : typed.email
		}))
	}));
	const checks = recordChecks(everyone, filter.today);
	return everyone
		.filter((person) => person.status === filter.status)
		.map((person) => ({
			id: person.id,
			fullName: person.fullName,
			category: person.category,
			gender: person.gender,
			checks: checks.get(person.id) ?? [],
			missing: missingDetails(person)
		}))
		.filter((person) => person.missing.length > 0 || person.checks.length > 0);
}

/** One member with family, batch and guardians, or null if missing or out of scope. */
/**
 * One person's page. Teachers get part of it: name, age, contacts and health notes, never
 * the person's own phone, email, address, exact birth date or family.
 */
export async function getMember(
	db: Db,
	actor: Actor,
	id: string,
	today: StudioDate = studioToday()
) {
	const found = await db.query.member.findFirst({
		where: eq(member.id, id),
		with: {
			family: true,
			defaultBatch: true,
			guardians: {
				orderBy: asc(memberGuardian.position),
				with: {
					guardianMember: {
						columns: {
							id: true,
							fullName: true,
							gender: true,
							phone: true,
							email: true,
							defaultBatchId: true
						}
					}
				}
			}
		}
	});
	if (!found || !canSee(actor, found)) return null;
	const teacher = actor.role === 'instructor';

	// Being linked as a guardian doesn't share that adult's contact details with everyone
	// who can see the child: only people who can see the guardian themselves get the phone,
	// and the child's teacher, who may need to call.
	const guardians = found.guardians.map(({ guardianMember, ...link }) => ({
		...link,
		email: can(actor, 'member.edit') ? link.email : null,
		/** Whether they have a page here that this person may open. */
		canOpen: guardianMember !== null && canSee(actor, guardianMember),
		guardianMember: guardianMember && {
			id: guardianMember.id,
			fullName: guardianMember.fullName,
			gender: guardianMember.gender,
			phone: teacher || canSee(actor, guardianMember) ? guardianMember.phone : null,
			email: !teacher && canSee(actor, guardianMember) ? guardianMember.email : null
		}
	}));

	let privateNote: string | null = null;
	if (can(actor, 'member.privateNotes', { memberId: id, defaultBatchId: found.defaultBatchId })) {
		privateNote = await privateNoteOf(db, id);
	}
	const age = found.dateOfBirth ? ageOn(found.dateOfBirth, today) : null;
	/** What the edit form hands back, so it can't overwrite a newer change (see updateMember). */
	const revision = can(actor, 'member.edit') ? revisionOf(found, privateNote) : null;
	const whole = { ...found, guardians, privateNote, age, revision };
	if (!teacher) return whole;
	return {
		...whole,
		phone: null,
		email: null,
		address: null,
		dateOfBirth: null,
		familyId: null,
		family: null
	};
}

/** Families to pick from: all for owners, otherwise only those with someone the actor can see. */
export async function listFamilies(db: Db, actor: Actor) {
	authorize(actor, 'member.register');
	const scope = visibleMembers(actor);
	return db
		.select({
			id: family.id,
			name: family.name,
			memberCount: sql<number>`count(${member.id})::int`
		})
		.from(family)
		.leftJoin(member, eq(member.familyId, family.id))
		.groupBy(family.id)
		.having(scope ? sql`bool_or(${scope})` : undefined)
		.orderBy(asc(sql`lower(${family.name})`));
}

/**
 * What the add/edit form may offer: batches still running, families, and senior members they can see as guardians.
 * These are the same rules `validate` enforces when the form is saved.
 */
export async function memberFormChoices(db: Db, actor: Actor, today: StudioDate) {
	authorize(actor, 'member.register');
	const [batches, families, seniors] = await Promise.all([
		db
			.select({
				id: batch.id,
				name: batch.name,
				eligibility: batch.eligibility,
				activeUntil: batch.activeUntil
			})
			.from(batch)
			.orderBy(asc(batch.sort), asc(batch.createdAt)),
		listFamilies(db, actor),
		listMembers(db, actor, { category: 'senior' })
	]);
	return {
		batches: batches
			.filter((b) => !b.activeUntil || b.activeUntil >= today)
			.map(({ id, name, eligibility }) => ({ id, name, eligibility })),
		families,
		guardianCandidates: seniors.map(({ id, fullName, phone }) => ({ id, fullName, phone }))
	};
}

/** A family with only the members the actor may see. */
export async function getFamily(db: Db, actor: Actor, id: string) {
	const [found] = await db.select().from(family).where(eq(family.id, id));
	if (!found) return null;
	const members = await listMembers(db, actor, { familyId: id });
	if (members.length === 0 && actor.role !== 'owner') return null;
	return { ...found, members };
}
