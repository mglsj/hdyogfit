import { expect, test } from '@playwright/test';
import { expectNavItems, mainNav, signIn } from './fixtures';

test('the teacher sees only their assigned batch and no money screens', async ({ browser }) => {
	// The teacher signs in first (claiming the invitation), then the owner assigns them the evening batch.
	const page = await (await browser.newContext()).newPage();
	await signIn(page, 'instructor');
	const ownerPage = await (await browser.newContext()).newPage();
	await signIn(ownerPage, 'owner');
	await ownerPage.goto('/more/batches');
	await ownerPage.getByRole('link', { name: /Evening/ }).click();
	await ownerPage.getByLabel('Teacher').selectOption({ label: 'Teacher Tara' });
	await ownerPage.getByRole('button', { name: 'Save' }).last().click();
	await expect(ownerPage).toHaveURL(/\/more\/batches$/);

	await page.reload();
	await expectNavItems(page, ['Home', 'Attendance', 'Members', 'More']);
	await mainNav(page).getByRole('link', { name: 'Members' }).click();
	await expect(page.getByRole('link', { name: /Arjun Mehta/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /Meera Mehta/ })).toHaveCount(0);

	await page.goto('/finance');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
	await page.goto('/more/access');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
});

test('a parent sees only the child they were given access to', async ({ page }) => {
	await signIn(page, 'parent');
	await expectNavItems(page, ['Home', 'More']);
	await expect(page.getByRole('link', { name: /Arjun Mehta/ })).toBeVisible();
	// Same family, but the other adult never shared their records.
	await expect(page.getByRole('link', { name: /Meera Mehta/ })).toHaveCount(0);
	await page.getByRole('link', { name: /Arjun Mehta/ }).click();
	await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
	await page.goto('/members/new');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
});
