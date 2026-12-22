import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';

test.beforeEach(async ({ page }) => {
	await signIn(page, 'owner');
});

function futureDate(daysAhead: number) {
	const d = new Date(Date.now() + daysAhead * 86_400_000);
	return d.toISOString().slice(0, 10);
}

test('an owner closes the studio for a holiday and removes it again', async ({
	page
}, testInfo) => {
	const reason = `Festival ${testInfo.project.name}`;
	await page.goto('/more/calendar');
	await page.getByRole('link', { name: 'Add a holiday or change' }).click();
	await page.getByLabel('Holiday: studio closed').check();
	await page.getByLabel('Date').fill(futureDate(testInfo.project.name === 'phone' ? 10 : 11));
	await page.getByLabel('Reason (members will see this)').fill(reason);
	await page.getByRole('button', { name: 'Save' }).click();

	const row = page
		.getByRole('listitem')
		.or(page.locator('[data-slot=item]'))
		.filter({ hasText: reason });
	await expect(row).toBeVisible();
	await row.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText(reason)).toHaveCount(0);
});

test('an owner moves one class to another day, and undoes it', async ({ page }, testInfo) => {
	// A Saturday at least two weeks away, and the Sunday after it (batches rest on Sundays).
	const first = new Date(`${futureDate(testInfo.project.name === 'phone' ? 14 : 21)}T00:00:00Z`);
	first.setUTCDate(first.getUTCDate() + ((6 - first.getUTCDay() + 7) % 7));
	const saturday = first.toISOString().slice(0, 10);
	const sunday = new Date(first.getTime() + 86_400_000).toISOString().slice(0, 10);
	const reason = `Moved ${testInfo.project.name}`;
	await page.goto('/more/calendar/new');
	await page.getByLabel('Move one class to another day').check();
	await page.getByLabel('Which day’s class?').fill(saturday);
	await page.getByLabel('Which batch').selectOption({ label: 'Evening' });
	await page.getByLabel('Reason (members will see this)').fill(reason);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Choose the new day')).toBeVisible();
	await page.getByLabel('Move it to').fill(sunday);
	await page.getByRole('button', { name: 'Save' }).click();

	const row = page.locator('[data-slot=item]').filter({ hasText: reason });
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('Class moved · Evening · 5:00');
	await row.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText(reason)).toHaveCount(0);
});

test('an owner schedules a new price without changing today’s price', async ({
	page
}, testInfo) => {
	const monthly = testInfo.project.name === 'phone' ? '1100' : '1150';
	await page.goto('/more');
	await page.getByRole('link', { name: 'Prices' }).click();
	await page.getByRole('link', { name: /^Senior/ }).click();
	await page.getByLabel('Per month (₹)').fill(monthly);
	await page.getByLabel('New price starts on').fill(futureDate(60));
	await page.getByRole('button', { name: 'Save' }).click();

	await expect(page).toHaveURL(/\/more\/packages$/);
	const senior = page.getByRole('link', { name: /^Senior/ });
	await expect(senior).toContainText('₹1,000');
	await expect(senior).toContainText(`₹${monthly.slice(0, 1)},${monthly.slice(1)} per month`);
});

test('a price that already applied cannot be rewritten', async ({ page }) => {
	await page.goto('/more/packages/junior');
	await page.getByLabel('New price starts on').fill('2026-04-01');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('This price has already been used.')).toBeVisible();
});

test('an owner invites a parent and limits what they can see', async ({ page }, testInfo) => {
	const email = `family-${testInfo.project.name}@example.com`;
	await page.goto('/more/access/invite');
	await page.getByLabel('Name').fill('Grandma');
	await page.getByLabel('Their Google email').fill(email);
	await page.getByLabel('Arjun Mehta').check();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(
		page.getByText('Done. Ask them to open the app and sign in with Google.')
	).toBeVisible();
	await expect(page.getByText(email)).toBeVisible();
});
