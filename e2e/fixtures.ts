import { expect, type Page, type Locator } from '@playwright/test';
import type { Database } from '../src/lib/server/db/client';
import {
	batch,
	batchSchedule,
	family,
	invitation,
	invitationMember,
	member,
	memberGuardian,
	membership,
	membershipMember,
	user,
	userProfile
} from '../src/lib/server/db/schema';
import { seedPackages } from '../src/lib/server/services/packages';
import { seedLedgerAccounts } from '../src/lib/server/services/ledger';

/** Synthetic studio: two batches, the five packages, a family and invited people (see scripts/local-sign-in.ts). */
export async function seedStudio(database: Database) {
	await seedLedgerAccounts(database.db);
	await seedPackages(database.db, '2026-04-01');
	const [morning, evening] = await database.db
		.insert(batch)
		.values([
			{ name: 'Morning', activeFrom: '2026-04-01', sort: 0 },
			{ name: 'Evening', activeFrom: '2026-04-01', sort: 1 }
		])
		.returning({ id: batch.id });
	await database.db.insert(batchSchedule).values([
		{
			batchId: morning.id,
			effectiveFrom: '2026-04-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '05:45',
			endTime: '06:45'
		},
		{
			batchId: evening.id,
			effectiveFrom: '2026-04-01',
			weekdays: [1, 2, 3, 4, 5, 6],
			startTime: '17:00',
			endTime: '18:00'
		}
	]);
	const [fam] = await database.db
		.insert(family)
		.values({ name: 'Mehta' })
		.returning({ id: family.id });
	const [mother, son, neighbour] = await database.db
		.insert(member)
		.values([
			{
				fullName: 'Meera Mehta',
				phone: '+919111111111',
				joiningDate: '2026-04-01',
				category: 'senior',
				defaultBatchId: morning.id,
				familyId: fam.id
			},
			{
				fullName: 'Arjun Mehta',
				joiningDate: '2026-04-01',
				category: 'junior',
				defaultBatchId: evening.id,
				familyId: fam.id
			},
			{
				fullName: 'Neighbour Nair',
				phone: '+919222222222',
				joiningDate: '2026-04-01',
				category: 'senior',
				defaultBatchId: evening.id
			}
		])
		.returning({ id: member.id });
	void neighbour;
	await database.db
		.insert(memberGuardian)
		.values({ memberId: son.id, guardianMemberId: mother.id, relation: 'mother' });

	await database.db.insert(invitation).values([
		{ email: 'owner@hdyogfit.test', displayName: 'Owner One', role: 'owner' },
		{ email: 'owner2@hdyogfit.test', displayName: 'Owner Two', role: 'owner' },
		{ email: 'instructor@hdyogfit.test', displayName: 'Teacher Tara', role: 'instructor' }
	]);
	// Superadmins are made on the studio's computer, so this one has already signed in.
	const [superadmin] = await database.db
		.insert(user)
		.values({ name: 'Super Sana', email: 'superadmin@hdyogfit.test', emailVerified: true })
		.returning({ id: user.id });
	await database.db.insert(userProfile).values({
		userId: superadmin.id,
		role: 'owner',
		superadmin: true,
		displayName: 'Super Sana',
		locale: 'en'
	});
	// The parent may see only their son, not the other adult in the family.
	const [parent] = await database.db
		.insert(invitation)
		.values({ email: 'parent@hdyogfit.test', displayName: 'Parent Pooja', role: 'client' })
		.returning({ id: invitation.id });
	await database.db.insert(invitationMember).values({ invitationId: parent.id, memberId: son.id });
}

/** Picks someone on the local sign-in page, and a language on their first visit. */
export async function signIn(page: Page, user: string, language: 'English' | 'हिंदी' = 'English') {
	await page.goto('/login');
	await page.getByRole('button', { name: /sign in|साइन इन/i }).click();
	await page.getByRole('button', { name: `${user}@hdyogfit.test` }).click();
	await page.waitForURL((url) => url.hostname === 'localhost' && !url.pathname.startsWith('/api/'));
	if (new URL(page.url()).pathname === '/welcome') {
		await page.getByRole('button', { name: language }).click();
		await page.waitForURL((url) => url.pathname === '/');
	}
}

/** The navigation that matches the viewport: bottom bar on phones, sidebar on tablets. */
export function mainNav(page: Page) {
	return page.getByRole('navigation').filter({ visible: true });
}

export async function expectNavItems(page: Page, labels: string[]) {
	await expect(mainNav(page).getByRole('link')).toHaveText(labels);
}

/** The e2e database, for arranging and checking what a journey can't see on screen. */
export async function e2eDatabase() {
	const { createDatabase } = await import('../src/lib/server/db/client');
	const { E2E_DATABASE_URL } = await import('../playwright.config');
	return createDatabase(E2E_DATABASE_URL);
}

/** A fresh synthetic adult in a batch, so journeys don't share attendance between runs. */
export async function addMember(fullName: string, batchName: string) {
	const database = await e2eDatabase();
	const { eq } = await import('drizzle-orm');
	const [found] = await database.db.select().from(batch).where(eq(batch.name, batchName));
	const [created] = await database.db
		.insert(member)
		.values({
			fullName,
			phone: '+919333333333',
			joiningDate: '2026-04-01',
			category: 'senior',
			defaultBatchId: found.id
		})
		.returning({ id: member.id });
	return created.id;
}

/** Puts someone on a per-class plan, for journeys about what a visit costs. */
export async function givePerClassPlan(memberId: string, startDate: string) {
	const database = await e2eDatabase();
	const [plan] = await database.db
		.insert(membership)
		.values({ kind: 'per_class', packageId: 'senior', party: `member:${memberId}`, startDate })
		.returning({ id: membership.id });
	await database.db.insert(membershipMember).values({ membershipId: plan.id, memberId });
}

/** True on Sundays in India, when the seeded batches have no class. */
export function isStudioSunday() {
	const weekday = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Asia/Kolkata',
		weekday: 'short'
	}).format(new Date());
	return weekday === 'Sun';
}

/** Picks an option from a drop-down list by what it says. */
export async function choose(list: Locator, option: string | RegExp) {
	await list.click();
	await list.page().getByRole('option', { name: option, exact: true }).click();
	await expect(list).toHaveText(option);
}
