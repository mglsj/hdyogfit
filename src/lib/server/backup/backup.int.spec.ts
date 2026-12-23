import { Pool } from '@neondatabase/serverless';
import { it, expect } from 'vitest';
import { restore } from '../../../../scripts/restore';
import {
	testDatabase,
	resetDatabase,
	createUserWithRole,
	TEST_DATABASE_URL
} from '../testing/database';
import { createDatabase } from '../db/client';
import { apikey } from '../db/schema';
import { seedPackages } from '../services/packages';
import { createBatch } from '../services/schedule';
import { registerMember } from '../services/members';
import { createMembership } from '../services/memberships';
import { applyMarks, openRoster } from '../services/attendance';
import { lockMonth } from '../services/finance';
import { recordPayment } from '../services/payments';
import { generateBackupKeys } from './crypto';
import { buildBackup, openBackup } from './index';

it('restores a synthetic paid visit into a new database and refuses a second restore', async () => {
	const source = testDatabase();
	await resetDatabase(source);
	const owner = await createUserWithRole(source, 'owner');
	const date = '2026-06-01';
	await seedPackages(source.db, date);
	const batch = await createBatch(source, owner, {
		name: 'Morning',
		capacity: null,
		eligibility: 'all',
		activeFrom: date,
		weekdays: [1, 2, 3, 4, 5, 6],
		startTime: '05:45',
		endTime: '06:45',
		instructorUserId: null
	});
	const member = await registerMember(source, owner, {
		fullName: 'Test Member',
		phone: '9111111111',
		joiningDate: date,
		category: 'senior',
		defaultBatchId: batch.id,
		family: { kind: 'none' },
		guardians: []
	});
	await createMembership(source, owner, {
		kind: 'per_class',
		packageId: 'senior',
		memberIds: [member.id],
		startDate: date
	});
	const { session } = await openRoster(source, owner, batch.id, date);
	await applyMarks(source, owner, date, [
		{
			opId: crypto.randomUUID(),
			sessionId: session.id,
			memberId: member.id,
			intended: 'present',
			baseVersion: 0
		}
	]);
	const party = 'member:' + member.id;
	await recordPayment(source, owner, {
		opId: crypto.randomUUID(),
		party,
		receivedOn: date,
		cashPaise: 6000,
		upiPaise: 0
	});
	await lockMonth(source, owner, '2026-06');
	const now = new Date();
	await source.db.insert(apikey).values({
		name: 'Laptop',
		key: 'scrambled',
		referenceId: owner.userId,
		createdAt: now,
		updatedAt: now
	});
	const keys = await generateBackupKeys();
	const key = await crypto.subtle.exportKey('jwk', keys.privateKey);
	const { bytes } = await buildBackup(source, await crypto.subtle.exportKey('jwk', keys.publicKey));
	const { manifest } = await openBackup(bytes, key);
	expect(manifest.checks.payers).toEqual([{ party, due: 0, credit: 1000 }]);
	expect(manifest.tables.attendance.count).toBe(1);
	expect(manifest.tables.user.count).toBe(1);
	const name = 'restore_' + crypto.randomUUID().replaceAll('-', '');
	const target = new URL(TEST_DATABASE_URL);
	target.pathname = '/' + name;
	const admin = new Pool({ connectionString: TEST_DATABASE_URL });
	try {
		await admin.query('CREATE DATABASE ' + name);
		try {
			const report: string[] = [];
			await restore(bytes, key, target.href, (line) => report.push(line));
			expect(report.at(-1)).toBe('PASS verified restore committed');
			// It may have been removed since the backup, so it waits for a superadmin.
			const restored = await createDatabase(target.href).db.select().from(apikey);
			expect(restored).toMatchObject([{ name: 'Laptop', enabled: false }]);
			await expect(restore(bytes, key, target.href)).rejects.toThrow('not empty');
		} finally {
			await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)');
		}
	} finally {
		await admin.end();
	}
}, 60000);
