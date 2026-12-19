import { expect, test, type Page } from '@playwright/test';
import { and, eq } from 'drizzle-orm';
import { attendance, charge, membershipMember } from '../src/lib/server/db/schema';
import { addMember, e2eDatabase, isStudioSunday, signIn } from './fixtures';

test.skip(isStudioSunday(), 'The seeded batches have no class on Sundays.');

async function openMorning(page: Page) {
	await page.goto('/attendance');
	await page.getByRole('link', { name: /Morning/ }).click();
	await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
}

const tick = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(name) });

test('a tick made without signal waits on the phone and is sent when back online', async ({
	page,
	context
}, info) => {
	const name = `Offline Olga ${info.project.name}`;
	await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await openMorning(page);
	await expect(page.getByText('All saved')).toBeVisible();

	await context.setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event('offline')));
	await tick(page, name).click();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText('1 tick waiting to send')).toBeVisible();
	await expect(page.getByText(/No internet/)).toBeVisible();

	await context.setOffline(false);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await expect(page.getByText('All saved')).toBeVisible();
	await page.reload();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'true');
});

test('two phones ticking the same person keep one mark and one charge', async ({
	browser
}, info) => {
	const name = `Twice Tanvi ${info.project.name}`;
	const memberId = await addMember(name, 'Morning');
	const first = await (await browser.newContext()).newPage();
	const second = await (await browser.newContext()).newPage();
	await signIn(first, 'owner');
	// The same owner on two phones (owner2 is kept for the first-visit language journeys).
	await signIn(second, 'owner');
	await openMorning(first);
	await openMorning(second);

	await tick(first, name).click();
	await tick(second, name).click();
	await expect(first.getByText('All saved')).toBeVisible();
	await expect(second.getByText('All saved')).toBeVisible();
	await second.reload();
	await expect(tick(second, name)).toHaveAttribute('aria-pressed', 'true');

	const database = await e2eDatabase();
	const marks = await database.db
		.select()
		.from(attendance)
		.where(eq(attendance.memberId, memberId));
	expect(marks).toHaveLength(1);
	const [plan] = await database.db
		.select()
		.from(membershipMember)
		.where(eq(membershipMember.memberId, memberId));
	const charges = await database.db
		.select()
		.from(charge)
		.where(and(eq(charge.membershipId, plan.membershipId), eq(charge.kind, 'day')));
	expect(charges.map((c) => c.amountPaise)).toEqual([5000]);
});

test('finishing a class marks everyone not ticked as absent', async ({ page }, info) => {
	const name = `Absent Anu ${info.project.name}`;
	await addMember(name, 'Evening');
	await signIn(page, 'owner');
	await page.goto('/attendance');
	await page.getByRole('link', { name: /Evening/ }).click();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'false');
	// Only the first run can finish today's evening class; later runs see it finished.
	const finish = page.getByRole('button', { name: 'Finish class' });
	if (await finish.isVisible()) {
		await finish.click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Finish class' }).click();
		await expect(page.getByText(/Class finished/)).toBeVisible();
		await expect(tick(page, name)).toContainText('Absent');
		await expect(page.getByText('Something went wrong')).toHaveCount(0);
	} else {
		await expect(page.getByText(/Class finished/)).toBeVisible();
	}
});

test('a class opened from the list still opens after a reload without signal', async ({
	page,
	context
}) => {
	await signIn(page, 'owner');
	await openMorning(page);
	await expect(page.getByText('All saved')).toBeVisible();
	// The app keeps the page and the roster on the phone once the service worker is running.
	await expect
		.poll(() =>
			page.evaluate(async () => {
				await navigator.serviceWorker.ready;
				return !!navigator.serviceWorker.controller && !!(await caches.match(location.pathname));
			})
		)
		.toBe(true);

	await context.setOffline(true);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
	await expect(page.getByText('No internet. Showing the list saved on this phone.')).toBeVisible();
	await expect(tick(page, 'Meera Mehta')).toBeVisible();
	await context.setOffline(false);
});

test('an owner fixes a day on a member’s attendance calendar', async ({ page }, info) => {
	const name = `Calendar Cara ${info.project.name}`;
	const id = await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await page.goto(`/members/${id}`);
	await page.getByRole('main').getByRole('link', { name: 'Attendance', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Attendance calendar' })).toBeVisible();

	// Today has a Morning class nobody marked yet.
	const today = page.locator('[data-bits-day][data-today]');
	await expect(today).toHaveAccessibleName(/: Not marked$/);
	await today.click();
	await expect(page.getByText('What really happened on this day?')).toBeVisible();
	await page
		.getByRole('group', { name: 'Morning' })
		.getByRole('button', { name: 'Came', exact: true })
		.click();
	await expect(today).toHaveAccessibleName(/: Came$/);
	await expect(page.getByText('Came 1 · Missed 0')).toBeVisible();

	const database = await e2eDatabase();
	const rows = await database.db.select().from(attendance).where(eq(attendance.memberId, id));
	expect(rows.map((r) => r.status)).toEqual(['present']);
});
