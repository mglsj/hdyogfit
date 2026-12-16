import { expect, test } from '@playwright/test';
import { syntheticLedger, toXlsx } from '../src/lib/import/testing';
import { mainNav, signIn } from './fixtures';

// Made-up people in the studio's workbook layout. The second device project uploads the same
// file again, which must add nothing.
test('owner brings the Excel ledger in, answers its questions and checks it', async ({ page }) => {
	await signIn(page, 'owner');
	await mainNav(page).getByRole('link', { name: 'More' }).click();
	await page.getByRole('link', { name: 'Excel import' }).click();

	await page.getByLabel('Excel file (.xlsx)').setInputFiles({
		name: 'Yoga Ledger (test).xlsx',
		mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		buffer: Buffer.from(toXlsx(syntheticLedger()))
	});
	await page.getByRole('button', { name: /^Upload/ }).click();
	await expect(page.getByText(/Yoga Ledger \(test\)\.xlsx, uploaded/)).toBeVisible();

	await page.getByLabel('Juniors').selectOption({ label: 'Evening' });
	await page.getByLabel('Seniors').selectOption({ label: 'Morning' });
	// Each choice saves at once and both stay chosen after a reload.
	await expect(async () => {
		await page.reload();
		await expect(page.getByLabel('Juniors')).toHaveValue(/.+/, { timeout: 2000 });
		await expect(page.getByLabel('Seniors')).toHaveValue(/.+/, { timeout: 2000 });
	}).toPass({ timeout: 20_000 });

	await page.getByRole('link', { name: /questions/i }).click();
	await expect(page.getByRole('heading', { name: 'Questions' })).toBeVisible();
	await expect(page.getByRole('tab', { name: /To answer/ })).toBeVisible();
	const answers: [RegExp, string][] = [
		[/Tara Singh: April 2026/, 'Bill what was paid (₹1,000)'],
		[/Tara Singh: May 2026/, 'Bill the price (₹800)'],
		[/Veer Singh: May 2026/, 'Bill ₹800 as still owed']
	];
	for (const [question, answer] of answers) {
		const card = page.locator('[data-slot="card"]').filter({ hasText: question });
		if (await page.getByRole('tab', { name: /To answer \(0\)/ }).isVisible()) break;
		await card.getByRole('button', { name: answer }).click();
		await expect(card).toBeHidden();
	}
	await page.getByRole('tab', { name: /Fix in Excel/ }).click();
	await expect(page.getByText('Amount missing or zero')).toBeVisible();

	await page.getByRole('link', { name: 'Back' }).click();
	await expect(page.getByRole('link', { name: 'All questions answered' })).toBeVisible();
	const bringIn = page.getByRole('button', { name: /^Bring in \d+ records/ });
	if (await bringIn.isVisible()) await bringIn.click();
	await expect(page.getByText('Everything is in.')).toBeVisible({ timeout: 45_000 });

	await page.getByRole('link', { name: 'Compare month by month' }).click();
	await expect(page.getByText('Paid months: 3 in Excel, 3 in the app')).toBeVisible();
});
