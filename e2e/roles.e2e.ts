import { expect, test } from '@playwright/test';
import { e2eDatabase, expectNavItems, mainNav, signIn, choose } from './fixtures';

test('the teacher works with their own batch only: no adding members, no money screens', async ({
	browser
}) => {
	// The teacher signs in first (claiming the invitation), then the owner assigns them the evening batch.
	const page = await (await browser.newContext()).newPage();
	await signIn(page, 'instructor');
	const ownerPage = await (await browser.newContext()).newPage();
	await signIn(ownerPage, 'owner');
	await ownerPage.goto('/more/batches');
	await ownerPage.getByRole('link', { name: /Evening/ }).click();
	await choose(ownerPage.getByLabel('Teacher'), 'Teacher Tara');
	await ownerPage.getByRole('button', { name: 'Save' }).last().click();
	await expect(ownerPage).toHaveURL(/\/more\/batches$/);

	await page.reload();
	await expectNavItems(page, ['Home', 'Attendance', 'Members', 'My work', 'More']);
	await expect(page.getByRole('heading', { name: "Today's classes" })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Add a member' })).toHaveCount(0);
	await mainNav(page).getByRole('link', { name: 'Attendance' }).click();
	// Only owners go past today, to plan a teacher's leave.
	await expect(page.getByRole('button', { name: 'Next day' })).toBeDisabled();
	await expect(page.getByRole('link', { name: /Evening/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /Morning/ })).toHaveCount(0);

	await page.goto('/members');
	await expect(page.getByRole('link', { name: /Arjun Mehta/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /Meera Mehta/ })).toHaveCount(0);
	await page.goto('/members/new');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();

	await page.goto('/finance');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
	// The menu stays, so there is a way on from here.
	await expect(mainNav(page).getByRole('link', { name: 'Attendance' })).toBeVisible();
	await page.goto('/more/access');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
});

test('a parent sees only the child they were given access to', async ({ page }) => {
	await signIn(page, 'parent');
	await expectNavItems(page, ['Home', 'Fees', 'More']);
	await expect(page.getByText('Arjun Mehta')).toBeVisible();
	// Same family, but the other adult never shared their records.
	await expect(page.getByText('Meera Mehta')).toHaveCount(0);
	await page.goto('/members');
	await expect(page.getByRole('link', { name: /Meera Mehta/ })).toHaveCount(0);
	await page.goto('/members/new');
	await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
});

test('only a superadmin sees backups and activity, and adds or removes owners', async ({
	browser
}, info) => {
	const page = await (await browser.newContext()).newPage();
	await signIn(page, 'owner');
	await page.goto('/more');
	await expect(page.getByRole('link', { name: 'People and access' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Backup', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Activity' })).toHaveCount(0);
	for (const path of ['/more/backup', '/more/activity', '/more/keys']) {
		await page.goto(path);
		await expect(page.getByText("You don't have permission to do this.")).toBeVisible();
	}
	await page.goto('/more/access/invite');
	await expect(page.getByRole('radio', { name: /Teacher/ })).toBeVisible();
	await expect(page.getByRole('radio', { name: /Owner/ })).toHaveCount(0);
	await page.goto('/more/access');
	await page.getByRole('link', { name: /Super Sana/ }).click();
	await expect(page.getByText('A superadmin can’t be changed in the app.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Turn off access' })).toHaveCount(0);

	// An owner of this run's own, so other journeys keep theirs.
	const name = `Olive ${info.project.name}`;
	const { user, userProfile } = await import('../src/lib/server/db/schema');
	const { db } = await e2eDatabase();
	const [olive] = await db
		.insert(user)
		.values({ name, email: `${info.project.name}-${Date.now()}@example.test`, emailVerified: true })
		.returning({ id: user.id });
	await db.insert(userProfile).values({ userId: olive.id, role: 'owner', displayName: name });

	const admin = await (await browser.newContext()).newPage();
	await signIn(admin, 'superadmin');
	await admin.goto('/more/access/invite');
	await expect(admin.getByRole('radio', { name: /Owner/ })).toBeVisible();
	await admin.goto(`/more/access/${olive.id}`);
	await admin.getByRole('button', { name: 'Remove as owner' }).click();
	await admin.getByRole('alertdialog').getByRole('button', { name: 'Remove as owner' }).click();
	await expect(admin.getByText('Can see', { exact: true })).toBeVisible();
	await admin.goto('/more/activity');
	await expect(admin.getByText('Removed an owner').first()).toBeVisible();
});
