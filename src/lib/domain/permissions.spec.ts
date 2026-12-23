import { describe, expect, it } from 'vitest';
import { can, type Actor } from './permissions';

const owner: Actor = { role: 'owner', userId: 'u-owner', batchIds: [], memberIds: [] };
const instructor: Actor = {
	role: 'instructor',
	userId: 'u-inst',
	batchIds: ['morning'],
	memberIds: []
};
const parent: Actor = { role: 'client', userId: 'u-parent', batchIds: [], memberIds: ['m-child'] };

const child = { memberId: 'm-child', defaultBatchId: 'evening' };
const morningAdult = { memberId: 'm-adult', defaultBatchId: 'morning' };

describe('can', () => {
	it('lets only owners register members', () => {
		expect(can(owner, 'member.register')).toBe(true);
		expect(can(instructor, 'member.register')).toBe(false);
		expect(can(parent, 'member.register')).toBe(false);
	});

	it('shows instructors the people and health notes of their own batches only', () => {
		for (const action of ['member.view', 'member.privateNotes'] as const) {
			expect(can(instructor, action, morningAdult)).toBe(true);
			expect(can(instructor, action, child)).toBe(false);
			expect(can(instructor, action, { memberId: 'm-none', defaultBatchId: null })).toBe(false);
			expect(can(instructor, action)).toBe(false);
			expect(can(owner, action, child)).toBe(true);
		}
		expect(can(instructor, 'member.browse')).toBe(true);
		expect(can(parent, 'member.browse')).toBe(false);
	});

	it('keeps logins, backups, keys and health notes closed to an API key, even a superadmin’s', () => {
		const superadmin: Actor = { ...owner, superadmin: true };
		const claude: Actor = { ...superadmin, via: { keyId: 'k-1', name: 'Laptop' } };
		for (const action of [
			'access.manage',
			'owners.manage',
			'keys.manage',
			'backup.download',
			'member.privateNotes'
		] as const) {
			expect(can(superadmin, action, child)).toBe(true);
			expect(can(claude, action, child)).toBe(false);
		}
		expect(can(owner, 'keys.manage')).toBe(false);
		expect(can(claude, 'member.edit', child)).toBe(true);
		expect(can(claude, 'activity.view')).toBe(true);
	});

	it('lets a client see only members they were explicitly granted', () => {
		expect(can(parent, 'member.view', child)).toBe(true);
		expect(can(parent, 'member.view', morningAdult)).toBe(false);
	});

	it('keeps editing, teachers’ records and studio settings with owners only', () => {
		for (const action of [
			'member.edit',
			'teachers.manage',
			'access.manage',
			'schedule.manage',
			'packages.manage',
			'finance.view'
		] as const) {
			expect(can(owner, action, morningAdult)).toBe(true);
			expect(can(instructor, action, morningAdult)).toBe(false);
			expect(can(parent, action, child)).toBe(false);
		}
	});

	it('keeps other owners, backups and the activity log with superadmins', () => {
		const superadmin: Actor = { ...owner, superadmin: true };
		for (const action of ['owners.manage', 'backup.download', 'activity.view'] as const) {
			expect(can(superadmin, action)).toBe(true);
			expect(can(owner, action)).toBe(false);
			// The mark means nothing on anyone but an owner.
			expect(can({ ...instructor, superadmin: true }, action)).toBe(false);
			expect(can({ ...parent, superadmin: true }, action)).toBe(false);
		}
		expect(can(superadmin, 'finance.view')).toBe(true);
	});

	it('never shows a family health notes', () => {
		expect(can(parent, 'member.privateNotes', child)).toBe(false);
	});

	it('denies a member-scoped action when no member is given', () => {
		expect(can(parent, 'member.view')).toBe(false);
	});
});

describe('can: attendance and billing', () => {
	it('lets staff take attendance, instructors only for their own batches', () => {
		expect(can(owner, 'attendance.mark', undefined, 'evening')).toBe(true);
		expect(can(instructor, 'attendance.mark', undefined, 'morning')).toBe(true);
		expect(can(instructor, 'attendance.mark', undefined, 'evening')).toBe(false);
		expect(can(parent, 'attendance.mark', undefined, 'evening')).toBe(false);
	});

	it('lets an instructor standing in take that class on that day only', () => {
		const standIn: Actor = {
			...instructor,
			standIns: [{ batchId: 'evening', date: '2026-06-02' }]
		};
		expect(can(standIn, 'attendance.mark', undefined, 'evening', '2026-06-02')).toBe(true);
		expect(can(standIn, 'attendance.mark', undefined, 'evening', '2026-06-03')).toBe(false);
		expect(can(standIn, 'attendance.mark', undefined, 'evening')).toBe(false);
		expect(can(standIn, 'member.view', child)).toBe(false);
	});

	it('keeps renewals, memberships and charges with owners', () => {
		expect(can(owner, 'billing.manage')).toBe(true);
		expect(can(instructor, 'billing.manage')).toBe(false);
		expect(can(parent, 'billing.manage')).toBe(false);
	});
});
