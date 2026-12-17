import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { e2eDatabase, signIn } from './fixtures';

const FORBIDDEN = "You don't have permission to do this.";

/** Payments for the parent's family and for a neighbour, and a notice, made by an owner. */
async function arrange(tag: string) {
	const database = await e2eDatabase();
	const { eq } = await import('drizzle-orm');
	const { member, user, userProfile } = await import('../src/lib/server/db/schema');
	const { recordPayment } = await import('../src/lib/server/services/payments');
	const { addAnnouncement } = await import('../src/lib/server/services/announcements');
	const { studioToday } = await import('../src/lib/domain/calendar');

	const [created] = await database.db
		.insert(user)
		.values({
			name: 'Owner',
			email: `owner-${crypto.randomUUID()}@example.test`,
			emailVerified: true
		})
		.returning({ id: user.id });
	await database.db
		.insert(userProfile)
		.values({ userId: created.id, role: 'owner', displayName: 'Owner' });
	const owner = { role: 'owner' as const, userId: created.id, batchIds: [], memberIds: [] };

	const byName = async (fullName: string) =>
		(await database.db.select().from(member).where(eq(member.fullName, fullName)))[0];
	const meera = await byName('Meera Mehta');
	const neighbour = await byName('Neighbour Nair');
	const today = studioToday();
	const pay = (party: string, rupees: number) =>
		recordPayment(database, owner, {
			opId: crypto.randomUUID(),
			party,
			receivedOn: today,
			cashPaise: rupees * 100,
			upiPaise: 0
		});
	const ours = await pay(`family:${meera.familyId}`, 300);
	const theirs = await pay(`member:${neighbour.id}`, 500);
	await addAnnouncement(database, owner, {
		title: `Picnic on Sunday ${tag}`,
		body: 'Bring a mat.',
		startsOn: today,
		endsOn: null
	});
	return { ours, theirs, meeraId: meera.id };
}

test('a parent sees notices, their child and their own receipts, and nothing else', async ({
	page
}, info) => {
	const { ours, theirs, meeraId } = await arrange(info.project.name);
	await signIn(page, 'parent');

	await expect(page.getByText(`Picnic on Sunday ${info.project.name}`)).toBeVisible();
	await expect(page.getByText('Arjun Mehta')).toBeVisible();
	await page.getByRole('link', { name: 'Classes attended' }).click();
	await expect(page.getByRole('heading', { name: 'Arjun Mehta' })).toBeVisible();
	await expect(page.getByText(/^Came \d+ · Missed \d+$/)).toBeVisible();
	await expect(page.getByRole('grid')).toBeVisible();

	await page.goto('/my/fees');
	await expect(page.getByRole('heading', { name: 'Mehta family' })).toBeVisible();
	await expect(page.getByText(theirs.receiptNumber)).toHaveCount(0);
	await page.getByRole('link', { name: new RegExp(ours.receiptNumber) }).click();
	await expect(page.getByRole('heading', { name: ours.receiptNumber })).toBeVisible();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download PDF' }).click();
	const bytes = await readFile((await (await download).path())!);
	expect(bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');

	// A statement of the family's bills and payments downloads as a PDF too.
	await page.goto('/my/fees');
	await page.getByRole('link', { name: 'Statement to download' }).first().click();
	await expect(page.getByRole('heading', { name: 'Statement' })).toBeVisible();
	const statement = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download PDF' }).click();
	const pdf = await readFile((await (await statement).path())!);
	expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');

	// Typing someone else's address shows nothing of theirs.
	for (const path of [
		`/my/receipts/${theirs.id}`,
		`/finance/receipts/${theirs.id}`,
		`/my/attendance/${meeraId}`
	]) {
		await page.goto(path);
		await expect(page.getByText(FORBIDDEN)).toBeVisible();
		await expect(page.getByText(theirs.receiptNumber)).toHaveCount(0);
	}
});

test('an owner posts a notice and staff see it on Home', async ({ page }, info) => {
	const title = `Closed for Holi ${info.project.name}`;
	await signIn(page, 'owner');
	await page.goto('/more');
	await page.getByRole('link', { name: 'Notices' }).click();
	await page.getByRole('link', { name: 'Add a notice' }).click();
	await page.getByLabel('Heading').fill(title);
	await page.getByLabel('Details (optional)').fill('Classes resume the next day.');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText(title)).toBeVisible();

	await page.goto('/');
	await expect(page.getByText(title)).toBeVisible();

	await page.goto('/more/notices');
	await page
		.getByRole('listitem')
		.or(page.locator('[data-slot=item]'))
		.filter({ hasText: title })
		.getByRole('button', { name: 'Remove' })
		.click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText(title)).toHaveCount(0);
});
