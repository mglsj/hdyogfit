import { expect, test, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { member, memberGuardian } from '../src/lib/server/db/schema';
import { e2eDatabase, signIn } from './fixtures';

/** Anything the page's own security rules stopped, which would mean a part of it is broken. */
function blockedBy(page: Page) {
	const blocked: string[] = [];
	page.on('console', (message) => {
		if (/Content.Security.Policy/i.test(message.text())) blocked.push(message.text());
	});
	return blocked;
}

const editPage = (id: string) => `/members/${id}/edit`;

async function memberCalled(fullName: string) {
	const { db } = await e2eDatabase();
	const [found] = await db.select().from(member).where(eq(member.fullName, fullName));
	return found;
}

test('pages can’t be framed or stored, and every page names itself in the tab', async ({
	page
}) => {
	const blocked = blockedBy(page);
	const login = await page.goto('/login');
	expect(login?.headers()['x-frame-options']).toBe('DENY');
	expect(login?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
	await expect(page).toHaveTitle('Sign in · Heeradhan YogFit');

	await signIn(page, 'owner');
	for (const [path, title] of [
		['/', 'Home'],
		['/members', 'Members'],
		['/finance', 'Finance'],
		['/finance/reports/fees', 'Fee sheet'],
		['/attendance', 'Attendance'],
		['/more', 'More']
	]) {
		const answer = await page.goto(path);
		const headers = answer!.headers();
		expect(headers['x-frame-options'], path).toBe('DENY');
		expect(headers['x-content-type-options'], path).toBe('nosniff');
		expect(headers['content-security-policy'], path).toContain("script-src 'self' 'nonce-");
		expect(headers['cache-control'], path).toContain('no-store');
		await expect(page).toHaveTitle(`${title} · Heeradhan YogFit`);
		await page.waitForLoadState('networkidle');
	}
	// Moving inside the app changes the name too.
	await page.goto('/more');
	await page.getByRole('link', { name: 'Prices' }).click();
	await expect(page).toHaveTitle('Prices · Heeradhan YogFit');
	expect(blocked).toEqual([]);
});

test('leaving a half-filled form asks first', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/members');
	const add = page.getByRole('link', { name: 'Add member' }).filter({ visible: true }).first();
	await add.click();
	const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });

	// Looking around without changing anything leaves straight away.
	await page.getByLabel('Full name').click();
	await page.getByRole('link', { name: 'Back' }).click();
	await expect(page).toHaveURL(/\/members$/);

	await add.click();
	await page.getByLabel('Full name').fill('Half Written');
	await page.getByRole('link', { name: 'Back' }).click();
	await question.getByRole('button', { name: 'Keep editing' }).click();
	await expect(page).toHaveURL(/\/members\/new$/);
	await expect(page.getByLabel('Full name')).toHaveValue('Half Written');

	// The phone's own back button asks as well.
	await page.evaluate(() => history.back());
	await question.getByRole('button', { name: 'Leave', exact: true }).click();
	await expect(page).toHaveURL(/\/members$/);
	await add.click();
	await expect(page.getByLabel('Full name')).toHaveValue('');
	await expect(page.getByLabel('Joining date')).not.toHaveValue('');
});

test('amounts typed for one payer are asked about, and never reach the next one', async ({
	page
}) => {
	await signIn(page, 'owner');
	const son = await memberCalled('Arjun Mehta');
	const party = son.familyId ? `family:${son.familyId}` : `member:${son.id}`;
	await page.goto(`/finance/pay?party=${encodeURIComponent(party)}`);
	await page.getByLabel('Note').fill('Half written');
	await page.getByRole('link', { name: 'Change' }).click();
	const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });
	await question.getByRole('button', { name: 'Leave', exact: true }).click();
	await expect(page).toHaveURL(/\/finance\/pay$/);
	await page.getByRole('searchbox').fill('Mehta');
	await page.getByRole('main').getByRole('link').filter({ hasText: 'Mehta' }).first().click();
	await expect(page.getByLabel('Note')).toHaveValue('');
});

test('two changed forms on one page ask once', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/more/batches');
	await page.getByRole('main').getByRole('link').filter({ hasText: 'Morning' }).first().click();
	await page.getByLabel('Why the change?').first().fill('New hall');
	await page.getByLabel('Batch name').fill('Early');
	await page.getByRole('link', { name: 'Back' }).click();
	const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });
	await expect(question).toHaveCount(1);
	await question.getByRole('button', { name: 'Leave', exact: true }).click();
	await expect(page).toHaveURL(/\/more\/batches$/);
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('settings ask before losing a choice, and save without asking', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/more/settings');
	const back = page.getByRole('link', { name: 'Back' });
	await page.getByRole('radio', { name: 'Finance' }).click();
	await back.click();
	const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });
	await question.getByRole('button', { name: 'Keep editing' }).click();
	const reloaded = page.waitForEvent('load');
	await page.getByRole('button', { name: 'Save' }).click();
	await reloaded;
	await expect(page.getByRole('radio', { name: 'Finance' })).toBeChecked();
	await page.getByRole('radio', { name: 'Studio' }).click();
	const again = page.waitForEvent('load');
	await page.getByRole('button', { name: 'Save' }).click();
	await again;
});

test('an edit form left open can’t undo what someone else has saved', async ({
	page
}, testInfo) => {
	const { db } = await e2eDatabase();
	const son = await memberCalled('Arjun Mehta');
	const [kid] = await db
		.insert(member)
		.values({
			fullName: `Stale ${testInfo.project.name}`,
			joiningDate: '2026-04-01',
			category: 'junior',
			defaultBatchId: son.defaultBatchId
		})
		.returning();
	await db.insert(memberGuardian).values({
		memberId: kid.id,
		name: 'Old Guardian',
		phone: '+919333333333',
		email: 'old-guardian@hdyogfit.test',
		relation: 'uncle'
	});
	await signIn(page, 'owner');
	await page.goto(`/members/${kid.id}`);
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Address').fill('Lane 2');

	// Meanwhile another owner takes the guardian's email off.
	await db.update(memberGuardian).set({ email: null }).where(eq(memberGuardian.memberId, kid.id));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('nothing was saved')).toBeVisible();
	const guardians = () =>
		db.select().from(memberGuardian).where(eq(memberGuardian.memberId, kid.id));
	expect((await guardians())[0].email).toBeNull();

	// Doing what the message says works.
	await page.getByRole('link', { name: 'Back' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Leave', exact: true }).click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await expect(page).toHaveURL(editPage(kid.id));
	await expect(page.getByLabel('Address')).toHaveValue('');
	await expect(page.getByText('nothing was saved')).toHaveCount(0);
	await page.getByLabel('Address').fill('Lane 2');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(new RegExp(`/members/${kid.id}$`));
	expect((await guardians())[0].email).toBeNull();
	expect((await memberCalled(kid.fullName)).address).toBe('Lane 2');
});
