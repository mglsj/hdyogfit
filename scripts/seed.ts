// Sets up a fresh database:
//   bun scripts/seed.ts --owner you@gmail.com "Your Name"   invite the first owner (repeat for the second)
//   bun scripts/seed.ts --studio                            packages, prices and the two default batches
//   bun scripts/seed.ts --demo                              synthetic test people for local development
// Uses DATABASE_URL from .env. Every step is safe to run twice.
import { eq, sql } from 'drizzle-orm';
import { createDatabase, type Database } from '../src/lib/server/db/client';
import { useLocalDatabase } from './local-db';
import {
	batch,
	batchSchedule,
	family,
	invitation,
	invitationMember,
	member,
	memberGuardian
} from '../src/lib/server/db/schema';
import { seedPackages } from '../src/lib/server/services/packages';
import { normalizeEmail } from '../src/lib/domain/invitations';

const STUDIO_START = '2026-04-01';
const MON_SAT = [1, 2, 3, 4, 5, 6];

async function inviteOwner(database: Database, email: string, displayName: string) {
	const normalized = normalizeEmail(email);
	const [existing] = await database.db
		.select({ id: invitation.id })
		.from(invitation)
		.where(sql`lower(${invitation.email}) = ${normalized}`);
	if (existing) return console.log(`Already invited: ${normalized}`);
	await database.db.insert(invitation).values({ email: normalized, displayName, role: 'owner' });
	console.log(`Invited owner ${normalized}. They can now sign in.`);
}

async function seedBatches(database: Database) {
	const defaults = [
		{ name: 'Morning', startTime: '05:45', endTime: '06:45', sort: 0 },
		{ name: 'Evening', startTime: '17:00', endTime: '18:00', sort: 1 }
	];
	for (const b of defaults) {
		const [existing] = await database.db.select().from(batch).where(eq(batch.name, b.name));
		if (existing) continue;
		const [created] = await database.db
			.insert(batch)
			.values({ name: b.name, activeFrom: STUDIO_START, sort: b.sort })
			.returning({ id: batch.id });
		await database.db.insert(batchSchedule).values({
			batchId: created.id,
			effectiveFrom: STUDIO_START,
			weekdays: MON_SAT,
			startTime: b.startTime,
			endTime: b.endTime
		});
	}
	console.log('Packages and batches ready.');
}

/** Synthetic people only. Never put real member data in this file. */
async function seedDemo(database: Database) {
	const [{ count }] = await database.db.select({ count: sql<number>`count(*)::int` }).from(member);
	if (count > 0) return console.log('Members already exist; skipping demo data.');

	for (const [email, displayName, role] of [
		['owner@hdyogfit.test', 'Test Owner', 'owner'],
		['owner2@hdyogfit.test', 'Second Owner', 'owner'],
		['instructor@hdyogfit.test', 'Test Teacher', 'instructor']
	] as const) {
		await database.db.insert(invitation).values({ email, displayName, role }).onConflictDoNothing();
	}

	const batches = await database.db.select().from(batch);
	const morning = batches.find((b) => b.name === 'Morning')!.id;
	const evening = batches.find((b) => b.name === 'Evening')!.id;

	await database.transaction(async (tx) => {
		const [demo] = await tx.insert(family).values({ name: 'Demo' }).returning({ id: family.id });
		const [asha, kabir] = await tx
			.insert(member)
			.values([
				{
					fullName: 'Asha Demo',
					phone: '+919000000001',
					joiningDate: '2026-04-02',
					category: 'senior',
					defaultBatchId: morning,
					dateOfBirth: '1988-12-18',
					familyId: demo.id
				},
				{
					fullName: 'Kabir Demo',
					phone: '+919000000001',
					joiningDate: '2026-04-02',
					category: 'junior',
					defaultBatchId: evening,
					dateOfBirth: '2011-05-10',
					familyId: demo.id
				},
				{
					fullName: 'Ravi Sample',
					phone: '+919000000002',
					joiningDate: '2026-12-01',
					category: 'senior',
					defaultBatchId: evening
				}
			])
			.returning({ id: member.id });
		await tx
			.insert(memberGuardian)
			.values({ memberId: kabir.id, guardianMemberId: asha.id, relation: 'mother' });
		const [parent] = await tx
			.insert(invitation)
			.values({ email: 'parent@hdyogfit.test', displayName: 'Asha Demo', role: 'client' })
			.returning({ id: invitation.id });
		await tx.insert(invitationMember).values([
			{ invitationId: parent.id, memberId: asha.id },
			{ invitationId: parent.id, memberId: kabir.id }
		]);
	});
	console.log('Demo data added. Sign in and pick the owner, the teacher or the parent.');
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
await useLocalDatabase(url);
const database = createDatabase(url);
const args = process.argv.slice(2);

if (args[0] === '--owner' && args[1]) {
	await inviteOwner(database, args[1], args[2] ?? 'Owner');
} else if (args[0] === '--studio') {
	await seedPackages(database.db, STUDIO_START);
	await seedBatches(database);
} else if (args[0] === '--demo') {
	await seedPackages(database.db, STUDIO_START);
	await seedBatches(database);
	await seedDemo(database);
} else {
	console.log('Usage: bun scripts/seed.ts --owner <email> [name] | --studio | --demo');
}
