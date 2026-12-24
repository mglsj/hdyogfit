import { expect, test, type Page } from '@playwright/test';
import { batch, bill, family, member, payment, userProfile } from '../src/lib/server/db/schema';
import { e2eDatabase, signIn } from './fixtures';

/**
 * Every screen fits every phone, tablet and computer width, with normal and large phone text:
 * nothing makes the page scroll sideways and nothing is pushed past the edge of the screen.
 */
const WIDTHS = [320, 360, 412, 768, 1024, 1440];
/** 100% is normal text; 130% is a phone set to large text (the page follows it via text-scale). */
const TEXT_SIZES = ['100%', '130%'];

type Problem = { width: number; text: string; what: string };

/** What sticks out past the right edge, outside anything that is meant to scroll sideways. */
async function overflowAt(page: Page): Promise<Omit<Problem, 'width' | 'text'>[]> {
	return page.evaluate(() => {
		const width = document.documentElement.clientWidth;
		const out: { what: string }[] = [];
		if (document.documentElement.scrollWidth > width + 1)
			out.push({ what: `page scrolls sideways (${document.documentElement.scrollWidth}px)` });
		const scrolls = (el: Element | null): boolean => {
			for (let e = el?.parentElement; e && e !== document.body; e = e.parentElement) {
				const x = getComputedStyle(e).overflowX;
				if (x === 'auto' || x === 'scroll' || x === 'hidden' || x === 'clip') return true;
			}
			return false;
		};
		for (const el of document.body.querySelectorAll('*')) {
			const r = el.getBoundingClientRect();
			if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
			if (r.right > width + 1 && !scrolls(el)) {
				const label = (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '')
					.trim()
					.slice(0, 40);
				out.push({
					what: `<${el.tagName.toLowerCase()}> "${label}" ends at ${Math.round(r.right)}px`
				});
				if (out.length > 5) break;
			}
		}
		return out;
	});
}

async function checkEverySize(page: Page, path: string, problems: Problem[]) {
	await page.setViewportSize({ width: 412, height: 900 });
	const response = await page.goto(path);
	expect(response?.status(), path).toBeLessThan(400);
	await page.waitForLoadState('networkidle');
	for (const text of TEXT_SIZES) {
		await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
		for (const width of WIDTHS) {
			await page.setViewportSize({ width, height: 900 });
			for (const p of await overflowAt(page))
				problems.push({ width, text, ...p, what: `${path}: ${p.what}` });
		}
	}
}

/** The test sets its own sizes, so one device project is enough. */
const onePhoneRun = () => test.skip(test.info().project.name !== 'phone', 'sets its own sizes');

test('every owner screen fits from 320px phones to 1440px screens', async ({ page }) => {
	test.setTimeout(600_000);
	onePhoneRun();
	await signIn(page, 'superadmin');

	// A plan and a payment, so bill, receipt and payer pages exist.
	const database = await e2eDatabase();
	const { eq } = await import('drizzle-orm');
	const [arjun] = await database.db.select().from(member).where(eq(member.fullName, 'Arjun Mehta'));
	await page.goto(`/members/${arjun.id}/plan`);
	await page.getByRole('radio', { name: /^Monthly/ }).check();
	await page.getByRole('button', { name: 'Save' }).click();
	// The whole test may take ten minutes; a save that failed should say so in seconds.
	await page.waitForURL(`**/members/${arjun.id}`, { timeout: 15_000 });
	await page.goto('/finance');
	await page.getByRole('link', { name: 'Record a payment' }).click();
	await page.getByRole('searchbox', { name: 'Search a name or family' }).fill('Mehta');
	await page.getByRole('link', { name: /Mehta/ }).first().click();
	await page.getByLabel('Cash (₹)').fill('500');
	await page.getByRole('button', { name: /^Save/ }).click();
	await expect(page.getByRole('heading', { name: /^HYF\// })).toBeVisible();

	const [aBill] = await database.db.select().from(bill).limit(1);
	const [aPayment] = await database.db.select().from(payment).limit(1);
	const [fam] = await database.db.select().from(family).limit(1);
	const [morning] = await database.db.select().from(batch).where(eq(batch.name, 'Morning'));
	const [someone] = await database.db.select().from(userProfile).limit(1);
	const party = encodeURIComponent(aBill.party);

	const paths = [
		'/',
		'/attendance',
		`/attendance/${morning.id}`,
		'/members',
		'/members/new',
		`/members/${arjun.id}`,
		`/members/${arjun.id}/edit`,
		`/members/${arjun.id}/plan`,
		`/members/${arjun.id}/attendance`,
		`/families/${fam.id}`,
		'/finance',
		'/finance/pay',
		'/finance/expense',
		'/finance/money',
		'/more/packages',
		'/more/packages/senior',
		'/more/studio',
		'/more/reminders',
		`/finance/payer/${party}`,
		`/finance/bills/${aBill.id}`,
		`/finance/receipts/${aPayment.id}`,
		'/finance/reports',
		'/finance/reports/fees',
		...['payments', 'expenses', 'daybook', 'ledger', 'capital', 'dues', 'attendance', 'plans'].map(
			(k) => `/finance/reports/${k}`
		),
		'/more',
		'/more/access',
		'/more/access/invite',
		`/more/access/${someone.userId}`,
		'/more/backup',
		'/more/activity',
		'/more/keys',
		'/more/keys/new',
		'/more/batches',
		'/more/batches/new',
		`/more/batches/${morning.id}`,
		'/more/calendar',
		'/more/calendar/new',
		'/more/notices',
		'/more/notices/new',
		'/more/settings'
	];
	const problems: Problem[] = [];
	for (const path of paths) await checkEverySize(page, path, problems);
	expect(problems.map((p) => `${p.width}px ${p.text}: ${p.what}`)).toEqual([]);
});

test('every teacher screen fits from 320px phones to 1440px screens', async ({ page }) => {
	test.setTimeout(300_000);
	onePhoneRun();
	await signIn(page, 'instructor');
	const database = await e2eDatabase();
	const { eq } = await import('drizzle-orm');
	const [tara] = await database.db
		.select()
		.from(userProfile)
		.where(eq(userProfile.displayName, 'Teacher Tara'));
	const [evening] = await database.db
		.update(batch)
		.set({ instructorUserId: tara.userId })
		.where(eq(batch.name, 'Evening'))
		.returning();
	const [arjun] = await database.db.select().from(member).where(eq(member.fullName, 'Arjun Mehta'));
	const paths = [
		'/',
		'/members',
		`/members/${arjun.id}`,
		`/members/${arjun.id}/attendance`,
		'/attendance?date=2026-05-04',
		`/attendance/${evening.id}?date=2026-05-04`,
		`/work/${tara.userId}`,
		'/more'
	];
	const problems: Problem[] = [];
	for (const path of paths) await checkEverySize(page, path, problems);
	expect(problems.map((p) => `${p.width}px ${p.text}: ${p.what}`)).toEqual([]);
});

test('every family screen fits from 320px phones to 1440px screens', async ({ page }) => {
	test.setTimeout(300_000);
	onePhoneRun();
	await signIn(page, 'parent');
	const database = await e2eDatabase();
	const { eq } = await import('drizzle-orm');
	const [arjun] = await database.db.select().from(member).where(eq(member.fullName, 'Arjun Mehta'));
	const paths = ['/', '/my/fees', `/my/attendance/${arjun.id}`, '/more'];
	const problems: Problem[] = [];
	for (const path of paths) await checkEverySize(page, path, problems);
	expect(problems.map((p) => `${p.width}px ${p.text}: ${p.what}`)).toEqual([]);
});
