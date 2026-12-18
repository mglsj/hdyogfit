import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvent } from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import {
	getFamily,
	getMember,
	listFamilies,
	listMembers,
	registerMember,
	setMemberStatus,
	updateMember,
	type RegisterMemberInput
} from './members';
import { createBatch } from './schedule';
import { seedPackages } from './packages';
import { createMembership } from './memberships';
import { recordPayment } from './payments';
import { ForbiddenError, RuleError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;
let instructor: Actor;
let morningId: string;
let eveningId: string;

const batchInput = (name: string, startTime: string, endTime: string) => ({
	name,
	capacity: null,
	eligibility: 'all' as const,
	activeFrom: '2026-04-01',
	weekdays: [1, 2, 3, 4, 5, 6],
	startTime,
	endTime,
	instructorUserId: null
});

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	instructor = await createUserWithRole(database, 'instructor');
	morningId = (await createBatch(database, owner, batchInput('Morning', '05:45', '06:45'))).id;
	eveningId = (await createBatch(database, owner, batchInput('Evening', '17:00', '18:00'))).id;
	instructor = { ...instructor, batchIds: [morningId] };
});

const senior = (overrides: Partial<RegisterMemberInput> = {}): RegisterMemberInput => ({
	fullName: 'Asha Verma',
	phone: '98765 43210',
	joiningDate: '2026-04-01',
	category: 'senior',
	defaultBatchId: morningId,
	family: { kind: 'new', name: 'Verma' },
	guardians: [],
	...overrides
});

describe('members service', () => {
	it('filters members by status, and lists everyone when no status is given', async () => {
		const active = await registerMember(database, owner, senior());
		const inactive = await registerMember(database, owner, senior({ fullName: 'Dev Shah' }));
		await setMemberStatus(database, owner, inactive.id, 'inactive');
		expect(await listMembers(database.db, owner, { status: 'active' })).toMatchObject([
			{ id: active.id, gender: null }
		]);
		expect(await listMembers(database.db, owner, {})).toHaveLength(2);
		expect(await listMembers(database.db, owner, { status: 'inactive' })).toMatchObject([
			{ id: inactive.id }
		]);
		expect(await listMembers(database.db, owner, { status: 'active', search: 'Dev' })).toEqual([]);
	});

	it('combines batch, category and gender with name and phone search', async () => {
		const parent = await registerMember(database, owner, senior({ gender: 'female' }));
		const child = await registerMember(
			database,
			owner,
			senior({
				fullName: 'Kabir Verma',
				category: 'junior',
				gender: 'male',
				defaultBatchId: eveningId,
				guardians: [{ guardianMemberId: parent.id, relation: 'mother' }]
			})
		);
		const other = await registerMember(
			database,
			owner,
			senior({ fullName: 'Dev Shah', gender: 'other' })
		);
		const ids = async (filter: Parameters<typeof listMembers>[2]) =>
			(await listMembers(database.db, owner, filter)).map((row) => row.id);
		expect(await ids({ batchId: eveningId })).toEqual([child.id]);
		expect(await ids({ category: 'senior' })).toEqual([parent.id, other.id]);
		expect(await ids({ gender: 'other' })).toEqual([other.id]);
		expect(await ids({ gender: 'female', search: 'Verma' })).toEqual([parent.id]);
		const filter = { batchId: eveningId, category: 'junior', gender: 'male' } as const;
		expect(await ids({ ...filter, search: '43210' })).toEqual([child.id]);
		expect(await ids({ ...filter, search: 'Asha' })).toEqual([]);
	});

	it('matches family and individual payers until their bills are fully settled', async () => {
		const date = '2026-06-01';
		await seedPackages(database.db, date);
		const parent = await registerMember(database, owner, senior());
		const familyId = (await getMember(database.db, owner, parent.id))!.familyId!;
		const relative = await registerMember(
			database,
			owner,
			senior({
				fullName: 'Dev Verma',
				family: { kind: 'existing', familyId },
				gender: 'male'
			})
		);
		const solo = await registerMember(
			database,
			owner,
			senior({ fullName: 'Ravi Shah', family: { kind: 'none' } })
		);
		await registerMember(database, owner, senior({ fullName: 'No Bill' }));
		for (const id of [parent.id, solo.id]) {
			await createMembership(database, owner, {
				kind: 'monthly',
				packageId: 'senior',
				memberIds: [id],
				startDate: date
			});
		}
		const pay = (party: string, cashPaise: number) =>
			recordPayment(database, owner, {
				opId: crypto.randomUUID(),
				party,
				receivedOn: date,
				cashPaise,
				upiPaise: 0
			});
		const due = async () =>
			(await listMembers(database.db, owner, { due: date })).map((row) => row.id);
		await pay(`family:${familyId}`, 40000);
		expect(await due()).toEqual([parent.id, relative.id, solo.id]);
		expect(
			await listMembers(database.db, owner, { due: date, gender: 'male', search: 'Verma' })
		).toMatchObject([{ id: relative.id, gender: 'male' }]);
		expect(await listMembers(database.db, instructor, { due: date })).toEqual([]);
		// A month that hasn't started yet isn't due.
		expect(await listMembers(database.db, owner, { due: '2026-05-31' })).toEqual([]);
		await pay(`family:${familyId}`, 60000);
		expect(await due()).toEqual([solo.id]);
		await pay(`member:${solo.id}`, 100000);
		expect(await due()).toEqual([]);
	});

	it('registers a member without a login and stores a normalised phone', async () => {
		const { id } = await registerMember(database, owner, senior());
		const found = await getMember(database.db, owner, id);
		expect(found).toMatchObject({
			fullName: 'Asha Verma',
			phone: '+919876543210',
			category: 'senior',
			family: { name: 'Verma' },
			defaultBatch: { name: 'Morning' }
		});
	});

	it('refuses a junior without a guardian', async () => {
		await expect(registerMember(database, owner, senior({ category: 'junior' }))).rejects.toEqual(
			new RuleError('guardian_required', 'guardians')
		);
	});

	it('links a child to a parent member in the same family', async () => {
		const parent = await registerMember(database, owner, senior());
		const parentRecord = await getMember(database.db, owner, parent.id);
		const child = await registerMember(
			database,
			owner,
			senior({
				fullName: 'Kabir Verma',
				category: 'junior',
				defaultBatchId: eveningId,
				family: { kind: 'existing', familyId: parentRecord!.familyId! },
				guardians: [{ guardianMemberId: parent.id, relation: 'mother' }]
			})
		);
		const childRecord = await getMember(database.db, owner, child.id);
		expect(childRecord?.guardians).toEqual([
			expect.objectContaining({
				relation: 'mother',
				guardianMember: expect.objectContaining({ fullName: 'Asha Verma' })
			})
		]);
		const fam = await getFamily(database.db, owner, parentRecord!.familyId!);
		expect(fam?.members.map((m) => m.fullName).sort()).toEqual(['Asha Verma', 'Kabir Verma']);
	});

	it('lets only owners register members; instructors see no member records', async () => {
		await expect(
			registerMember(database, instructor, senior({ fullName: 'Morning Person' }))
		).rejects.toBeInstanceOf(ForbiddenError);
		const { id } = await registerMember(database, owner, senior({ fullName: 'Morning Person' }));
		expect(await listMembers(database.db, instructor, {})).toEqual([]);
		expect(await getMember(database.db, instructor, id)).toBeNull();
		expect((await listMembers(database.db, owner, {})).map((m) => m.fullName)).toEqual([
			'Morning Person'
		]);
	});

	it('keeps health notes away from instructors', async () => {
		const { id } = await registerMember(
			database,
			owner,
			senior({ privateNote: 'Knee surgery 2025' })
		);
		expect((await getMember(database.db, owner, id))?.privateNote).toBe('Knee surgery 2025');
		expect(await getMember(database.db, instructor, id)).toBeNull();
		await expect(
			registerMember(database, instructor, senior({ fullName: 'X', privateNote: 'asthma' }))
		).rejects.toBeInstanceOf(ForbiddenError);
	});

	it('hides members outside the actor’s scope', async () => {
		const { id } = await registerMember(database, owner, senior({ defaultBatchId: eveningId }));
		expect(await getMember(database.db, instructor, id)).toBeNull();
	});

	it('finds members by part of a name or phone number', async () => {
		await registerMember(database, owner, senior());
		await registerMember(database, owner, senior({ fullName: 'Ravi Shah', phone: '9000000001' }));
		expect(
			(await listMembers(database.db, owner, { search: 'verm' })).map((m) => m.fullName)
		).toEqual(['Asha Verma']);
		expect(
			(await listMembers(database.db, owner, { search: '0000001' })).map((m) => m.fullName)
		).toEqual(['Ravi Shah']);
	});

	it('refuses a batch the member is not eligible for', async () => {
		const juniorsOnly = await createBatch(database, owner, {
			...batchInput('Kids', '16:00', '17:00'),
			eligibility: 'junior'
		});
		await expect(
			registerMember(database, owner, senior({ defaultBatchId: juniorsOnly.id }))
		).rejects.toEqual(new RuleError('batch_not_eligible', 'defaultBatchId'));
	});

	it('lets only owners edit a member, keeping the category they set', async () => {
		const { id } = await registerMember(database, owner, senior());
		await updateMember(database, owner, id, {
			...senior(),
			fullName: 'Asha V. Verma',
			family: { kind: 'none' }
		});
		expect((await getMember(database.db, owner, id))?.fullName).toBe('Asha V. Verma');
		await expect(updateMember(database, instructor, id, senior())).rejects.toBeInstanceOf(
			ForbiddenError
		);
	});
});

describe('members service: scope and guardian rules', () => {
	const child = (guardianMemberId: string, overrides: Partial<RegisterMemberInput> = {}) =>
		senior({
			fullName: 'Kabir Verma',
			category: 'junior',
			family: { kind: 'none' },
			guardians: [{ guardianMemberId, relation: 'mother' }],
			...overrides
		});

	it('shows families to owners only', async () => {
		await registerMember(database, owner, senior({ family: { kind: 'new', name: 'Morning Fam' } }));
		expect((await listFamilies(database.db, owner)).map((f) => f.name)).toEqual(['Morning Fam']);
		await expect(listFamilies(database.db, instructor)).rejects.toBeInstanceOf(ForbiddenError);
	});

	it('refuses a family that does not exist', async () => {
		await expect(
			registerMember(
				database,
				owner,
				senior({ family: { kind: 'existing', familyId: crypto.randomUUID() } })
			)
		).rejects.toEqual(new RuleError('family_not_found', 'familyId'));
	});

	it('accepts only another senior member as a guardian', async () => {
		const parent = await registerMember(database, owner, senior());
		const kid = await registerMember(database, owner, child(parent.id));

		await expect(
			registerMember(database, owner, child(kid.id, { fullName: 'Sibling' }))
		).rejects.toEqual(new RuleError('guardian_not_eligible', 'guardianMemberId'));
		await expect(updateMember(database, owner, kid.id, child(kid.id))).rejects.toEqual(
			new RuleError('guardian_not_eligible', 'guardianMemberId')
		);
		await expect(
			registerMember(database, owner, child(crypto.randomUUID(), { fullName: 'Nobody' }))
		).rejects.toEqual(new RuleError('guardian_not_eligible', 'guardianMemberId'));
	});

	it('hides a guardian’s phone from someone who cannot see that guardian', async () => {
		const parent = await registerMember(database, owner, senior({ phone: '9111111111' }));
		const kid = await registerMember(database, owner, child(parent.id, { phone: '9222222222' }));
		const otherParent: Actor = { ...owner, role: 'client', memberIds: [kid.id] };

		const seen = await getMember(database.db, otherParent, kid.id);
		expect(seen?.guardians[0].guardianMember).toEqual(
			expect.objectContaining({ fullName: 'Asha Verma', phone: null })
		);
		const ownerView = await getMember(database.db, owner, kid.id);
		expect(ownerView?.guardians[0].guardianMember?.phone).toBe('+919111111111');
	});

	it('refuses to edit a member that does not exist', async () => {
		await expect(updateMember(database, owner, crypto.randomUUID(), senior())).rejects.toEqual(
			new RuleError('not_found')
		);
	});

	it('records the reason given for an edit', async () => {
		const { id } = await registerMember(database, owner, senior());
		await updateMember(database, owner, id, { ...senior(), reason: 'Moved house' });
		const [event] = await database.db
			.select()
			.from(auditEvent)
			.where(eq(auditEvent.action, 'member.update'));
		expect(event.reason).toBe('Moved house');
	});
});
