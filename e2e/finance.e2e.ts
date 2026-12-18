import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { addMember, signIn } from './fixtures';

test('an owner records a cash and UPI payment and downloads its receipt PDF', async ({
	page
}, info) => {
	const name = `Payer Priya ${info.project.name}`;
	await addMember(name, 'Morning');
	await signIn(page, 'owner');

	await page.goto('/finance');
	await page.getByRole('link', { name: 'Record a payment' }).click();
	await page.getByRole('searchbox', { name: 'Search a name or family' }).fill(name);
	await page.getByRole('link', { name: new RegExp(name) }).click();
	await page.getByLabel('Cash (₹)').fill('700');
	await page.getByLabel('UPI (₹)').fill('300');
	await expect(page.getByText('₹1,000 more than due is kept as advance.')).toBeVisible();
	await page.getByRole('button', { name: 'Save ₹1,000' }).click();

	await expect(page.getByRole('heading', { name: /^HYF\/\d{4}-\d{2}\/\d{4,}$/ })).toBeVisible();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download PDF' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toMatch(/^HYF-\d{4}-\d{2}-\d{4,}\.pdf$/);
	const bytes = await readFile((await file.path())!);
	expect(bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');

	// Back skips the saved form and returns to picking who pays, ready for the next one.
	await page.getByRole('link', { name: 'Back' }).click();
	await expect(page.getByRole('heading', { name: 'Who is paying?' })).toBeVisible();

	// The member's fees page shows the payment and the advance it left.
	await page.goto('/members?search=' + encodeURIComponent(name));
	await page.getByRole('link', { name: new RegExp(name) }).click();
	await page.getByRole('link', { name: 'Fees and payments' }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
	await expect(page.getByText('₹1,000').first()).toBeVisible();
});

test('an owner locks a past month and reopens it with a reason', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/finance?month=2026-01');
	const lock = page.getByRole('button', { name: 'Lock this month' });
	const reopen = page.getByRole('button', { name: 'Reopen' });
	await expect(lock.or(reopen)).toBeVisible();
	if (await reopen.isVisible()) {
		await reopen.click();
		await page.getByLabel('Reason').fill('Test reset');
		await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' }).click();
	}
	await lock.click();
	await expect(page.getByText('This month is locked')).toBeVisible();

	await page.getByRole('button', { name: 'Reopen' }).click();
	await page.getByLabel('Reason').fill('Forgot a cash payment');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' }).click();
	await expect(lock).toBeVisible();
});
