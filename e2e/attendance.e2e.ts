import { expect, test, type Page } from '@playwright/test';
import { and, eq } from 'drizzle-orm';
import { attendance, charge, classSession, membershipMember } from '../src/lib/server/db/schema';
import { studioToday } from '../src/lib/domain/calendar';
import { addDays } from '../src/lib/format';
import { addMember, e2eDatabase, givePerClassPlan, isStudioSunday, signIn } from './fixtures';

test.skip(isStudioSunday(), 'The seeded batches have no class on Sundays.');

async function openMorning(page: Page) {
	await page.goto('/attendance');
	await page.getByRole('link', { name: /Morning/ }).click();
	await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
}

/** Whether this phone can open the page without signal. */
const kept = (page: Page, path: string) =>
	page.evaluate(async (path) => {
		await navigator.serviceWorker.ready;
		return !!(await caches.match(path, { ignoreVary: true }));
	}, path);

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

test('an open class disappears when the phone changes hands', async ({ page, context }) => {
	await signIn(page, 'owner');
	const other = await context.newPage();
	await openMorning(other);
	await expect(tick(other, 'Meera Mehta')).toBeVisible();
	await page.goto('/more');
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
	await expect(other).toHaveURL(/\/login/);
	await signIn(page, 'parent');
	await expect(page.getByText('Arjun Mehta')).toBeVisible();
	await expect(other.getByText('Meera Mehta')).toHaveCount(0);
	await expect(other.getByRole('heading', { name: 'Morning' })).toHaveCount(0);
});

test('a phone that cannot save ticks warns until it sends them', async ({ page }, info) => {
	const name = `Storage Sia ${info.project.name}`;
	await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await openMorning(page);
	await page.evaluate(() => {
		Storage.prototype.setItem = () => {
			throw new DOMException('Full', 'QuotaExceededError');
		};
		window.dispatchEvent(new Event('offline'));
	});
	await tick(page, name).click();
	const warning = page.getByText(/Keep this page open/);
	await expect(warning).toBeVisible();
	await expect(page.getByText('All saved')).toHaveCount(0);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await expect(page.getByText('All saved')).toBeVisible();
	await expect(warning).toHaveCount(0);
	await page.reload();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'true');
});

test('two phones ticking the same person keep one mark and one charge', async ({
	browser
}, info) => {
	const name = `Twice Tanvi ${info.project.name}`;
	const memberId = await addMember(name, 'Morning');
	await givePerClassPlan(memberId, '2026-04-01');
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
	// The app keeps the page and the roster on the phone once the service worker is running,
	// which then answers the reload even if it started too late to look after this visit.
	await expect
		.poll(() =>
			page.evaluate(async () => {
				await navigator.serviceWorker.ready;
				return !!(await caches.match(location.pathname));
			})
		)
		.toBe(true);

	await context.setOffline(true);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
	await expect(page.getByText('No internet. Showing the list saved on this phone.')).toBeVisible();
	await expect(tick(page, 'Meera Mehta')).toBeVisible();

	// The installed app opens at the home page: without signal that is attendance.
	await expect.poll(() => kept(page, '/attendance')).toBe(true);
	await page.goto('/');
	await expect(page).toHaveURL(/\/attendance$/);
	await expect(page.getByRole('link', { name: /Morning/ })).toBeVisible();

	// Nothing else is kept on the phone, so other pages say why they can't open.
	await page.goto('/finance');
	await expect(page.getByRole('heading', { name: /No internet/ })).toBeVisible();
	await page.getByRole('link', { name: /Take attendance/ }).click();
	await expect(page.getByRole('link', { name: /Morning/ })).toBeVisible();
	await page.goto('/finance');
	await context.setOffline(false);
	await page.getByRole('link', { name: /Try again/ }).click();
	await expect(page.getByRole('heading', { name: 'Finance' })).toBeVisible();
});

test('pages kept by one version of the app survive an update that this phone lacks', async ({
	page,
	context
}) => {
	await signIn(page, 'owner');
	await openMorning(page);
	const path = new URL(page.url()).pathname;
	await expect.poll(() => kept(page, path)).toBe(true);

	// The server now sends pages that name files only the new version has.
	const classPage = (url: URL) => url.pathname === path;
	await context.route(classPage, (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<script src="/_app/immutable/entry/start.NEW.js"></script>New version'
		})
	);
	await page.goto(path);
	await expect(page.getByText('New version')).toBeVisible();
	await expect
		.poll(() => page.evaluate(async () => (await caches.keys()).includes('pages-next')))
		.toBe(true);
	await context.unroute(classPage);

	await context.setOffline(true);
	await page.goto(path);
	await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
	await expect(tick(page, 'Meera Mehta')).toBeVisible();
	await context.setOffline(false);
});

test('a phone whose clock is already on tomorrow still shows today', async ({ page }, info) => {
	const name = `Early Esha ${info.project.name}`;
	await addMember(name, 'Morning');
	const today = studioToday();
	await page.clock.install({ time: new Date(`${addDays(today, 1)}T00:00:20+05:30`) });
	await signIn(page, 'owner');
	await openMorning(page);
	await expect(tick(page, name)).toBeVisible();
	await expect(page.getByLabel('Day', { exact: true })).toHaveValue(today);
	await expect(page.getByText(/past midnight/)).toBeHidden();
});

test('a list left open past midnight moves to the new day', async ({ page, context }, info) => {
	const name = `Midnight Mira ${info.project.name}`;
	await addMember(name, 'Morning');
	const today = studioToday();
	const yesterday = addDays(today, -1);
	const oldClass = crypto.randomUUID();
	let midnight = false;
	// Until midnight the server still answers with yesterday's class.
	await context.route('**/getRoster*', async (route) => {
		if (midnight) return route.fallback();
		const response = await route.fetch();
		const [batch] = new URL(page.url()).pathname.split('/').slice(-1);
		const [{ id }] = await (
			await e2eDatabase()
		).db
			.select({ id: classSession.id })
			.from(classSession)
			.where(and(eq(classSession.batchId, batch), eq(classSession.date, today)));
		const body = (await response.text()).replaceAll(today, yesterday).replaceAll(id, oldClass);
		await route.fulfill({ response, body });
	});
	// Nothing is sent, so the queue shows which class and day each tick is for.
	await context.route('**/syncMarks*', (route) => route.abort());
	await page.clock.install({ time: new Date(`${yesterday}T23:58:00+05:30`) });
	await signIn(page, 'owner');
	await openMorning(page);
	const queued = () =>
		page.evaluate(() =>
			Object.keys(localStorage)
				.filter((key) => /:queue$/.test(key))
				.flatMap((key) => JSON.parse(localStorage.getItem(key)!) as Record<string, string>[])
				.map((q) => [q.date, q.sessionId])
		);
	await tick(page, name).click();
	await expect.poll(queued).toEqual([[yesterday, oldClass]]);
	await expect(page.getByText(/past midnight/)).toBeHidden();

	midnight = true;
	await page.clock.runFor('04:00');
	await expect(page.getByText(/past midnight/)).toBeVisible();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'false');
	await tick(page, name).click();
	await expect.poll(async () => (await queued()).length).toBe(2);
	const [first, second] = await queued();
	expect(first).toEqual([yesterday, oldClass]);
	expect(second[0]).toBe(today);
	expect(second[1]).not.toBe(oldClass);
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

test('an owner opens an earlier day, finishes it and still corrects it', async ({ page }, info) => {
	const name = `Earlier Esha ${info.project.name}`;
	await addMember(name, 'Morning');
	// The same weekday some weeks ago: a class day, and a different one for each viewport.
	const day = new Date(Date.now() - (info.project.name === 'phone' ? 14 : 21) * 86_400_000)
		.toISOString()
		.slice(0, 10);
	await signIn(page, 'owner');
	await page.goto('/attendance');
	// Days to come are for planning a teacher's leave.
	await expect(page.getByRole('button', { name: 'Next day' })).toBeEnabled();
	await page.getByLabel('Day', { exact: true }).fill(day);
	await page.getByLabel('Day', { exact: true }).press('Enter');
	await expect(page).toHaveURL(new RegExp(`date=${day}`));
	await page.getByRole('link', { name: /Morning/ }).click();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'false');

	const finish = page.getByRole('button', { name: 'Finish class' });
	await finish.click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Finish class' }).click();
	await expect(page.getByText('You can still tap a name to correct it.')).toBeVisible();

	await tick(page, name).click();
	await expect(page.getByText('All saved')).toBeVisible();
	await page.reload();
	await expect(tick(page, name)).toHaveAttribute('aria-pressed', 'true');

	// Back returns to that day's classes, not today's, and shows this one as marked.
	await page.getByRole('link', { name: 'Back' }).click();
	await expect(page).toHaveURL(new RegExp(`/attendance\\?date=${day}`));
	await expect(
		page.getByRole('link', { name: /Morning.*Marked · \d+ of \d+ came.*Edit/s })
	).toBeVisible();
	await expect(page.getByRole('link', { name: /Evening.*To be marked/s })).toBeVisible();
});

test('coming without a plan asks for one, and the plan can be changed afterwards', async ({
	page
}, info) => {
	const name = `Planless Pia ${info.project.name}`;
	const memberId = await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await openMorning(page);
	await tick(page, name).click();
	await expect(page.getByText('All saved')).toBeVisible();

	await page.goto('/');
	const card = page.locator('[data-slot=card]').filter({ hasText: name });
	await expect(card.getByText(/without a plan. Nothing has been charged/)).toBeVisible();
	await card.getByRole('link', { name: 'Set up plan' }).click();
	await page.getByRole('radio', { name: 'Pay per class' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Adult · Pay per class')).toBeVisible();

	await page.getByRole('link', { name: 'Change plan' }).click();
	await expect(page.getByRole('radio', { name: 'Pay per class' })).toBeChecked();
	await expect(page.getByText('1 class fee comes off: ₹50')).toBeVisible();
	await page.getByRole('radio', { name: 'Monthly' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Adult · Monthly')).toBeVisible();

	await page.goto(`/finance/payer/member:${memberId}`);
	await expect(page.getByText('₹1,000').first()).toBeVisible();
	await expect(page.getByText('Taken off')).toBeVisible();
	await page.goto('/');
	await expect(page.locator('[data-slot=card]').filter({ hasText: name })).toHaveCount(0);
});

test('a class on Home opens its attendance', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/');
	await page.getByRole('link', { name: /Morning.*(marked|Marked)/s }).click();
	await expect(page).toHaveURL(/\/attendance\/[0-9a-f-]+$/);
	await expect(page.getByRole('heading', { name: 'Morning' })).toBeVisible();
});

test('changing the day keeps the page and only the classes and teachers wait', async ({ page }) => {
	await signIn(page, 'owner');
	await page.goto('/attendance');
	await expect(page.getByRole('link', { name: /Morning/ })).toBeVisible();
	const day = page.getByLabel('Day', { exact: true });
	const before = await day.inputValue();
	const picker = await day.elementHandle();

	// Hold every data request until the page has been checked without it.
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route('**/_app/remote/**', async (route) => {
		await held;
		await route.continue();
	});

	await page.getByRole('button', { name: 'Previous day' }).click();
	await expect(day).not.toHaveValue(before);
	await expect(page.locator('[data-page-pending]')).toHaveCount(2);
	await expect(page.getByRole('link', { name: /Morning/ })).toHaveCount(0);
	expect(await picker!.evaluate((node) => node.isConnected)).toBe(true);

	// The buttons still answer while that day is loading.
	await page.getByRole('button', { name: 'Next day' }).click();
	await expect(day).toHaveValue(before);
	release();
	await expect(page.getByRole('link', { name: /Morning/ })).toBeVisible();
	await expect(page.locator('[data-page-pending]')).toHaveCount(0);
});

test('moving to another month keeps the money page and the calendar in place', async ({
	page
}, info) => {
	const id = await addMember(`Calendar Cara ${info.project.name}`, 'Morning');
	await signIn(page, 'owner');
	let release = () => {};
	let held = Promise.resolve();
	const hold = () => (held = new Promise<void>((resolve) => (release = resolve)));
	await page.route('**/_app/remote/**', async (route) => {
		await held;
		await route.continue();
	});

	await page.goto('/finance');
	await expect(page.locator('[data-page-pending]')).toHaveCount(0);
	hold();
	await page.getByRole('link', { name: 'Previous month' }).click();
	await expect(page.locator('[data-page-pending]').first()).toBeAttached();
	await expect(page.getByRole('link', { name: 'Record a payment' })).toBeVisible();
	await expect(page.getByText('Money received', { exact: true })).toBeVisible();
	release();
	await expect(page.locator('[data-page-pending]')).toHaveCount(0);

	await page.goto(`/members/${id}/attendance`);
	await expect(page.locator('[data-page-pending]')).toHaveCount(0);
	const calendar = page.getByRole('application');
	const name = (await calendar.getAttribute('aria-label')) ?? '';
	expect(name).not.toBe('');
	hold();
	await calendar.getByRole('button', { name: 'Previous' }).click();
	await expect(calendar).not.toHaveAttribute('aria-label', name);
	await expect(page.locator('[data-page-pending]').first()).toBeAttached();
	await expect(page.getByRole('heading', { name: /Calendar Cara/ })).toBeVisible();
	release();
	await expect(page.locator('[data-page-pending]')).toHaveCount(0);
});
