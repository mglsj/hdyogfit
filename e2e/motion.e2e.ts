import { expect, test, type Page } from '@playwright/test';
import { mainNav, signIn } from './fixtures';

/** The names of what is moving inside an element right now. */
const moving = (page: Page, selector: string) =>
	page.evaluate(
		(s) =>
			[...document.querySelectorAll(s)]
				.filter((el) => el.checkVisibility())
				.flatMap((el) => el.getAnimations({ subtree: true }))
				.map((a) => (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty),
		selector
	);

/** How far the menu's highlight is from the middle of the chosen tab. */
const pillGap = (page: Page) =>
	page.evaluate(() => {
		const middle = (el: Element) => {
			const r = el.getBoundingClientRect();
			return [r.x + r.width / 2, r.y + r.height / 2];
		};
		const pill = [...document.querySelectorAll('.nav-pill')].find((el) => el.checkVisibility())!;
		const tab = [...document.querySelectorAll('nav a[aria-current="page"]')].find((el) =>
			el.checkVisibility()
		)!;
		const [a, b] = [middle(pill), middle(tab)];
		return Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]));
	});

test('a tapped tab plays its icon once and the highlight lands on it', async ({ page }) => {
	await signIn(page, 'owner');
	await expect.poll(() => pillGap(page)).toBeLessThan(3);
	const tab = mainNav(page).getByRole('link', { name: 'Members' });
	// A touch screen, so only the tap can set it off. Watch from before: it is over in half a second.
	expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
	await page.evaluate(() => {
		const seen: string[] = [];
		Object.assign(window, { seen });
		document.addEventListener('animationstart', (e) => seen.push(e.animationName), true);
	});
	await tab.tap();
	await expect(page).toHaveURL(/\/members$/);
	await expect(tab).toHaveAttribute('aria-current', 'page');
	await expect.poll(() => pillGap(page)).toBeLessThan(3);
	expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toContain(
		'icon-hop'
	);
	expect(await page.evaluate(() => document.documentElement.dataset.going)).toBe('next');
	// A whole row presses in less than a button does.
	expect(
		await page
			.getByRole('main')
			.getByRole('link', { name: /Meera Mehta/ })
			.evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--press')))
	).toBe(0.98);
	// Then everything rests.
	await expect(tab).not.toHaveAttribute('data-play');
	await expect.poll(() => moving(page, 'nav')).toEqual([]);
});

test('with a mouse, a click plays an icon the pointer already played', async ({
	browser,
	baseURL
}, info) => {
	test.skip(info.project.name !== 'phone', 'brings its own mouse');
	const context = await browser.newContext({
		baseURL,
		viewport: { width: 1200, height: 800 },
		isMobile: false,
		hasTouch: false
	});
	const page = await context.newPage();
	await signIn(page, 'owner');
	const link = mainNav(page).getByRole('link', { name: 'Home' });
	await page.evaluate(() => {
		const seen: string[] = [];
		Object.assign(window, { seen });
		document.addEventListener('animationstart', (e) => seen.push(e.animationName), true);
	});
	const hops = () =>
		page.evaluate(
			() =>
				(window as unknown as { seen: string[] }).seen.filter((name) => name === 'icon-hop').length
		);
	await link.hover();
	await expect.poll(hops).toBe(1);
	await expect.poll(() => moving(page, 'nav')).toEqual([]);
	await link.click();
	await expect.poll(hops).toBe(2);
	await context.close();
});

test('nothing moves for someone who asked for less motion', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await signIn(page, 'owner');
	await page.evaluate(() => {
		const seen: string[] = [];
		Object.assign(window, { seen });
		document.addEventListener('animationstart', (e) => seen.push(e.animationName), true);
	});
	const tab = mainNav(page).getByRole('link', { name: 'Members' });
	await tab.click();
	await expect(tab).toHaveAttribute('aria-current', 'page');
	await expect.poll(() => pillGap(page)).toBeLessThan(3);
	const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
	expect(seen.filter((name) => name.startsWith('icon-') || name.startsWith('page-'))).toEqual([]);
});

type Slide = { from: number; to: number; shift: number };

for (const [name, tab, path, link] of [
	['a page that is ready', 'More', '/more', 'Studio details'],
	['a list that loads', 'Members', '/members', /Neighbour Nair/]
] as const)
	test(`pages slide from and to where they were scrolled: ${name}`, async ({ page }) => {
		// Where both pages were scrolled when their moving pictures are first shown, and how far
		// the old one is shifted.
		await page.addInitScript(() => {
			const slides: Slide[] = [];
			Object.assign(window, { slides });
			const start = document.startViewTransition.bind(document);
			document.startViewTransition = ((update: () => Promise<void>) => {
				const from = Math.round(scrollY);
				const transition = start(update);
				void transition.ready.then(() => {
					const old = getComputedStyle(
						document.documentElement,
						'::view-transition-old(studio-page)'
					);
					slides.push({
						from,
						to: Math.round(scrollY),
						shift: Math.round(parseFloat(old.translate.split(' ')[1] ?? '0'))
					});
				});
				return transition;
			}) as typeof document.startViewTransition;
		});
		const slide = (n: number) =>
			page.evaluate((i) => (window as unknown as { slides: Slide[] }).slides[i], n);

		await page.setViewportSize({ width: 412, height: 420 });
		await signIn(page, 'owner');
		// Opening the tab is a slide too; the ones to look at come after it.
		const first =
			1 + (await page.evaluate(() => (window as unknown as { slides: Slide[] }).slides.length));
		await mainNav(page).getByRole('link', { name: tab }).click();
		// The home page names members too.
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		const row = page.getByRole('main').getByRole('link', { name: link });
		await expect(row).toBeVisible();
		await expect.poll(() => slide(first - 1)).toBeTruthy();
		await page.evaluate(() => scrollTo(0, 90));
		await row.click();
		await expect.poll(() => slide(first)).toBeTruthy();
		const away = await slide(first);
		expect(away.from).toBeGreaterThan(0);
		// The old page stays where it was while it fades, instead of showing its top.
		expect(away).toMatchObject({ to: 0, shift: -away.from });

		await page.getByRole('link', { name: 'Back' }).click();
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		await expect.poll(() => slide(first + 1)).toBeTruthy();
		const back = await slide(first + 1);
		expect(back.shift).toBe(back.to - back.from);
		// A list slower than the short wait slides in as placeholders and is scrolled after.
		if (tab === 'More') expect(back.to).toBe(away.from);
		await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(away.from);
	});
