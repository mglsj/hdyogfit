import { expect, test } from '@playwright/test';
import { expectNavItems, mainNav, signIn } from './fixtures';

test('an invited owner signs in with the stand-in Google login and sees the studio', async ({
	page
}) => {
	await signIn(page, 'owner');
	await expect(page.getByRole('heading', { name: 'Namaste, Owner One' })).toBeVisible();
	await expectNavItems(page, ['Home', 'Attendance', 'Members', 'Finance', 'More']);
	await expect(page.getByText("Today's classes")).toBeVisible();
});

test('someone who was never invited is turned away with a clear message', async ({ page }) => {
	await signIn(page, 'stranger');
	await expect(page).toHaveURL(/\/login/);
	await expect(
		page.getByText('This Google account is not registered with the studio.')
	).toBeVisible();
});

test('a new person picks Hindi on first visit and the whole app switches', async ({ page }) => {
	await signIn(page, 'owner2', 'हिंदी');
	await expectNavItems(page, ['होम', 'हाज़िरी', 'सदस्य', 'हिसाब', 'और']);
	await expect(page.getByRole('heading', { name: 'नमस्ते, Owner Two' })).toBeVisible();
});

test('the language can be changed later in settings', async ({ page }) => {
	await signIn(page, 'owner2', 'हिंदी');
	await page.goto('/more/settings');
	await page.getByText('English').click();
	await page.getByRole('button', { name: 'सेव करें' }).click();
	// Saving reloads the page; counting waits until it has settled on one menu.
	await expect(mainNav(page).getByRole('link', { name: 'Members' })).toHaveCount(1);
	// Put it back for the next project run.
	await page.getByText('हिंदी').click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(mainNav(page).getByRole('link', { name: 'सदस्य' })).toHaveCount(1);
});

test('signing out returns to the login page', async ({ page }) => {
	await signIn(page, 'owner');
	await mainNav(page).getByRole('link', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
	await page.goto('/members');
	await expect(page).toHaveURL(/\/login/);
});

test('phones get a bottom bar and tablets a sidebar', async ({ page }, testInfo) => {
	await signIn(page, 'owner');
	const nav = mainNav(page);
	const box = (await nav.boundingBox())!;
	const viewport = page.viewportSize()!;
	const content = (await page.getByRole('main').boundingBox())!;
	if (testInfo.project.name === 'tablet') {
		expect(box.x + box.width).toBeLessThanOrEqual(content.x);
		expect(box.y).toBeLessThan(viewport.height / 2);

		// The button in the header folds the sidebar to icons, and it stays so after a reload.
		const toggle = page.getByRole('button', { name: 'Show or hide the menu' });
		const label = nav.getByText('Members', { exact: true });
		await toggle.click();
		await expect(label).toBeHidden();
		await expect(nav.getByRole('link')).toHaveCount(5);
		await expect
			.poll(async () => (await page.getByRole('main').boundingBox())!.width)
			.toBeGreaterThan(content.width);
		await page.reload();
		await expect(label).toBeHidden();
		await toggle.click();
		await expect(label).toBeVisible();
		await page.getByRole('button', { name: /Owner|Superadmin/ }).click();
		await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
	} else {
		expect(box.y + box.height).toBeCloseTo(viewport.height, -1);
		expect(box.width).toBe(viewport.width);
	}
});
