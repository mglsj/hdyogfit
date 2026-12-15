import { and, asc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { batch, family, member, memberGuardian, memberPrivateNote } from '../db/schema';
import type { StudioDate } from '#lib/domain/calendar.ts';
import {
	memberIssues,
	normalizePhone,
	type Category,
	type GuardianDraft
} from '#lib/domain/members.ts';
import { can, type Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { authorize, ForbiddenError, RuleError } from './errors';

export type FamilyChoice =
	{ kind: 'none' } | { kind: 'existing'; familyId: string } | { kind: 'new'; name: string };

export type RegisterMemberInput = {
	fullName: string;
	phone: string;
	joiningDate: StudioDate;
	category: Category;
	defaultBatchId: string;
	family: FamilyChoice;
	guardians: GuardianDraft[];
	email?: string | null;
	dateOfBirth?: StudioDate | null;
	gender?: 'female' | 'male' | 'other' | null;
	address?: string | null;
	emergencyName?: string | null;
	emergencyPhone?: string | null;
	/** Health and other sensitive notes. Owners only. */
	privateNote?: string | null;
};

/** SQL condition limiting members to what the actor may see. */
export function visibleMembers(actor: Actor): SQL | undefined {
	switch (actor.role) {
		case 'owner':
			return undefined;
		case 'instructor':
			return actor.batchIds.length ? inArray(member.defaultBatchId, actor.batchIds) : sql`false`;
		case 'client':
			return actor.memberIds.length ? inArray(member.id, actor.memberIds) : sql`false`;
	}
}

const blankToNull = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

async function validate(tx: Db, input: RegisterMemberInput) {
	const [issue] = memberIssues(input);
	if (issue) throw new RuleError(issue.code, issue.field);

	const [chosen] = await tx.select().from(batch).where(eq(batch.id, input.defaultBatchId));
	if (!chosen) throw new RuleError('required', 'defaultBatchId');
	if (chosen.eligibility !== 'all' && chosen.eligibility !== input.category) {
		throw new RuleError('batch_not_eligible', 'defaultBatchId');
	}
	if (input.emergencyPhone?.trim() && !normalizePhone(input.emergencyPhone)) {
		throw new RuleError('invalid_phone', 'emergencyPhone');
	}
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
		phone: normalizePhone(input.phone)!,
		email: blankToNull(input.email)?.toLowerCase() ?? null,
		joiningDate: input.joiningDate,
		category: input.category,
		defaultBatchId: input.defaultBatchId,
		dateOfBirth: input.dateOfBirth || null,
		gender: input.gender ?? null,
		address: blankToNull(input.address),
		emergencyName: blankToNull(input.emergencyName),
		emergencyPhone: input.emergencyPhone?.trim() ? normalizePhone(input.emergencyPhone) : null
	};
}

async function writeGuardians(tx: Db, memberId: string, guardians: GuardianDraft[]) {
	await tx.delete(memberGuardian).where(eq(memberGuardian.memberId, memberId));
	if (guardians.length === 0) return;
	await tx.insert(memberGuardian).values(
		guardians.map((g) => ({
			memberId,
			guardianMemberId: g.guardianMemberId || null,
			name: blankToNull(g.name),
			phone: g.phone?.trim() ? normalizePhone(g.phone) : null,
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
	if (input.privateNote?.trim() && !can(actor, 'member.privateNotes')) {
		throw new ForbiddenError('member.privateNotes');
	}
	return database.transaction(async (tx) => {
		await validate(tx, input);
		const familyId = await resolveFamily(tx, input.family);
		const [created] = await tx
			.insert(member)
			.values({ ...memberValues(input, familyId), createdBy: actor.userId })
			.returning({ id: member.id });
		await writeGuardians(tx, created.id, input.guardians);
		await writePrivateNote(tx, actor, created.id, input.privateNote);
		await audit(tx, actor, { action: 'member.register', entity: 'member', entityId: created.id });
		return created;
	});
}

export async function updateMember(
	database: Database,
	actor: Actor,
	id: string,
	input: RegisterMemberInput
) {
	authorize(actor, 'member.edit');
	await database.transaction(async (tx) => {
		await validate(tx, input);
		const familyId = await resolveFamily(tx, input.family);
		await tx.update(member).set(memberValues(input, familyId)).where(eq(member.id, id));
		await writeGuardians(tx, id, input.guardians);
		await writePrivateNote(tx, actor, id, input.privateNote);
		await audit(tx, actor, { action: 'member.update', entity: 'member', entityId: id });
	});
}

export async function setMemberStatus(
	database: Database,
	actor: Actor,
	id: string,
	status: 'active' | 'inactive'
) {
	authorize(actor, 'member.edit');
	await database.transaction(async (tx) => {
		await tx.update(member).set({ status }).where(eq(member.id, id));
		await audit(tx, actor, { action: `member.${status}`, entity: 'member', entityId: id });
	});
}

export async function listMembers(
	db: Db,
	actor: Actor,
	filter: { search?: string; batchId?: string; category?: Category; familyId?: string }
) {
	const conditions: (SQL | undefined)[] = [visibleMembers(actor)];
	const search = filter.search?.trim();
	if (search) {
		const digits = search.replace(/\D/g, '');
		conditions.push(
			or(
				ilike(member.fullName, `%${search}%`),
				digits.length >= 3 ? ilike(member.phone, `%${digits}%`) : undefined
			)
		);
	}
	if (filter.batchId) conditions.push(eq(member.defaultBatchId, filter.batchId));
	if (filter.category) conditions.push(eq(member.category, filter.category));
	if (filter.familyId) conditions.push(eq(member.familyId, filter.familyId));

	return db
		.select({
			id: member.id,
			fullName: member.fullName,
			phone: member.phone,
			category: member.category,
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
		.where(and(...conditions))
		.orderBy(asc(sql`lower(${member.fullName})`));
}

/** One member with family, batch and guardians, or null if missing or out of scope. */
export async function getMember(db: Db, actor: Actor, id: string) {
	const found = await db.query.member.findFirst({
		where: and(eq(member.id, id), visibleMembers(actor)),
		with: {
			family: true,
			defaultBatch: true,
			guardians: {
				with: { guardianMember: { columns: { id: true, fullName: true, phone: true } } }
			}
		}
	});
	if (!found) return null;

	let privateNote: string | null = null;
	if (can(actor, 'member.privateNotes')) {
		const [note] = await db
			.select()
			.from(memberPrivateNote)
			.where(eq(memberPrivateNote.memberId, id));
		privateNote = note?.note ?? null;
	}
	return { ...found, privateNote };
}

export async function listFamilies(db: Db, actor: Actor) {
	authorize(actor, 'member.register');
	return db
		.select({
			id: family.id,
			name: family.name,
			memberCount: sql<number>`count(${member.id})::int`
		})
		.from(family)
		.leftJoin(member, eq(member.familyId, family.id))
		.groupBy(family.id)
		.orderBy(asc(sql`lower(${family.name})`));
}

/** A family with only the members the actor may see. */
export async function getFamily(db: Db, actor: Actor, id: string) {
	const [found] = await db.select().from(family).where(eq(family.id, id));
	if (!found) return null;
	const members = await listMembers(db, actor, { familyId: id });
	if (members.length === 0 && actor.role !== 'owner') return null;
	return { ...found, members };
}
