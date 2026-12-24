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

test('a payment whose answer was lost is saved once, with the amount first sent', async ({
	page
}, info) => {
	const name = `Lost Leela ${info.project.name}`;
	const memberId = await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await page.goto(`/finance/pay?party=member:${memberId}`);
	await page.getByLabel('Cash (₹)').fill('1,50');
	await expect(page.getByRole('button', { name: /^Save/ })).toBeDisabled();
	await page.getByLabel('Cash (₹)').fill('500');

	// The studio saves it, but the phone never hears back.
	let lost = 0;
	await page.route('**/_app/remote/**', async (route) => {
		if (lost || route.request().method() !== 'POST') return route.fallback();
		lost++;
		await route.fetch();
		await route.abort();
	});
	await page.getByRole('button', { name: 'Save ₹500' }).click();
	await expect.poll(() => lost).toBe(1);

	await page.getByLabel('Cash (₹)').fill('800');
	await page.getByRole('button', { name: 'Save ₹800' }).click();
	await expect(page.getByText(/first try was saved with the earlier details/)).toBeVisible();
	await page.goto(`/finance/payer/member:${memberId}`);
	await expect(page.getByText('₹500').first()).toBeVisible();
	await expect(page.getByText('₹800')).toHaveCount(0);
});

test('an owner puts cash in the bank', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/finance/money');
	await page.getByRole('radio', { name: /Cash put in the bank|Deposit/i }).check();
	await page.getByLabel(/Amount/).fill('250');
	await page.getByRole('button', { name: /^Save/ }).click();
	await expect(page).toHaveURL(/\/finance(\?.*)?$/);
	await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('an owner corrects a payment that was entered wrong', async ({ page }, info) => {
	const name = `Wrong Wasim ${info.project.name}`;
	const memberId = await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await page.goto(`/finance/pay?party=member:${memberId}`);
	await page.getByLabel('Cash (₹)').fill('700');
	await page.getByRole('button', { name: 'Save ₹700' }).click();
	const heading = page.getByRole('heading', { name: /^HYF\/\d{4}-\d{2}\/\d{4,}$/ });
	await expect(heading).toBeVisible();
	const wrong = { number: await heading.innerText(), url: page.url() };

	await page.getByRole('link', { name: 'Edit payment' }).click();
	await expect(page.getByLabel('Cash (₹)')).toHaveValue('700');
	await page.getByLabel('Cash (₹)').fill('');
	await page.getByLabel('UPI (₹)').fill('800');
	await page.getByRole('button', { name: 'Save as ₹800' }).click();
	await expect(heading).toBeVisible();
	await expect(heading).not.toHaveText(wrong.number);
	const right = await heading.innerText();

	await page.goto(wrong.url);
	await expect(page.getByRole('alert').getByText(`The right receipt is ${right}.`)).toBeVisible();
	await page.getByRole('link', { name: 'Open the right receipt' }).click();
	await expect(heading).toHaveText(right);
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
