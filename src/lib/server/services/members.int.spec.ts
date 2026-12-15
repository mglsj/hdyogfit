import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import {
	getFamily,
	getMember,
	listMembers,
	registerMember,
	updateMember,
	type RegisterMemberInput
} from './members';
import { createBatch } from './schedule';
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

	it('lets instructors register members but only see their own batches', async () => {
		await registerMember(database, instructor, senior({ fullName: 'Morning Person' }));
		await registerMember(
			database,
			owner,
			senior({ fullName: 'Evening Person', defaultBatchId: eveningId })
		);
		expect((await listMembers(database.db, instructor, {})).map((m) => m.fullName)).toEqual([
			'Morning Person'
		]);
		expect((await listMembers(database.db, owner, {})).map((m) => m.fullName)).toEqual([
			'Evening Person',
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
		expect((await getMember(database.db, instructor, id))?.privateNote).toBeNull();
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
