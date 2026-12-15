import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { addMember, signIn } from './fixtures';

/** The settings page reloads itself after saving, to apply the language. */
async function saveAndReload(page: Page) {
	const reloaded = page.waitForEvent('load');
	await page.getByRole('button', { name: 'Save' }).click();
	await reloaded;
}

async function download(page: Page, button: string) {
	const pending = page.waitForEvent('download');
	await page.getByRole('button', { name: button, exact: true }).click();
	const file = await pending;
	return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
}

test('an owner finds a payment in the register and exports it as Excel and PDF', async ({
	page
}, info) => {
	const name = `Register Rani ${info.project.name}`;
	await addMember(name, 'Morning');
	await signIn(page, 'owner');

	await page.goto('/finance');
	await page.getByRole('link', { name: 'Record a payment' }).click();
	await page.getByRole('searchbox', { name: 'Search a name or family' }).fill(name);
	await page.getByRole('link', { name: new RegExp(name) }).click();
	await page.getByLabel('Cash (₹)').fill('450');
	await page.getByRole('button', { name: 'Save ₹450' }).click();
	await expect(page.getByRole('heading', { name: /^HYF\// })).toBeVisible();

	await page.goto('/finance');
	await page.getByRole('link', { name: 'Reports and Excel' }).click();
	await page.getByRole('link', { name: /Payments received/ }).click();
	await expect(page.getByRole('cell', { name: new RegExp(name) })).toBeVisible();

	// Only cash payments, then sorted by amount.
	await page.getByRole('combobox', { name: 'Paid by' }).selectOption('cash');
	await expect(page).toHaveURL(/method=cash/);
	await page.getByRole('button', { name: 'Sort by Total' }).click();

	const excel = await download(page, 'Excel');
	expect(excel.name).toMatch(/^payments-\d{4}-\d{2}\.xlsx$/);
	expect(excel.bytes.subarray(0, 2).toString('latin1')).toBe('PK');
	const pdf = await download(page, 'PDF');
	expect(pdf.name).toMatch(/\.pdf$/);
	expect(pdf.bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
});

test('an owner opens the fee sheet, filters juniors and exports it', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/finance/reports');
	await page.getByRole('link', { name: /Fee sheet/ }).click();
	await expect(page.getByRole('heading', { name: 'Fee sheet' })).toBeVisible();
	await expect(page.getByText(/^Year \d{4}-\d{2}$/)).toBeVisible();

	await page.getByRole('radio', { name: 'Junior' }).click();
	await expect(page).toHaveURL(/group=junior/);
	const excel = await download(page, 'Excel');
	expect(excel.name).toMatch(/^fee-sheet-\d{4}-\d{2}-junior\.xlsx$/);
	expect(excel.bytes.subarray(0, 2).toString('latin1')).toBe('PK');

	// An earlier year is one tap away.
	await page.getByRole('link', { name: 'Previous year' }).click();
	await expect(page).toHaveURL(/fy=\d{4}-\d{2}/);
});

test('an owner can open the money dashboard first', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/more/settings');
	await page.getByRole('radio', { name: 'Finance' }).check();
	await saveAndReload(page);

	await page.goto('/');
	await expect(page.getByRole('tab', { name: 'Finance' })).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByText('Cash surplus')).toBeVisible();
	await expect(page.getByText('Last 6 months')).toBeVisible();
	await page.getByRole('tab', { name: 'Studio' }).click();
	await expect(page.getByRole('link', { name: 'Add a member' })).toBeVisible();

	// Put it back for the other journeys.
	await page.goto('/more/settings');
	await page.getByRole('radio', { name: 'Studio' }).check();
	await saveAndReload(page);
	await page.goto('/');
	await expect(page.getByRole('tab', { name: 'Studio' })).toHaveAttribute('aria-selected', 'true');
});
