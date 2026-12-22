import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';

test.beforeEach(async ({ page }) => {
	await signIn(page, 'owner');
});

test('an owner registers a senior with just the basic details', async ({ page }, testInfo) => {
	const name = `Sunita ${testInfo.project.name}`;
	await page.goto('/members');
	await page.getByRole('link', { name: 'Add member' }).filter({ visible: true }).first().click();
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('Mobile number').fill('9876543210');
	await page.getByLabel('Usual batch').selectOption({ label: 'Morning' });
	await page.getByRole('button', { name: 'Save' }).click();

	// Straight on to how they pay.
	await expect(page).toHaveURL(/\/members\/[0-9a-f-]{36}\/plan\?new$/);
	await page.getByRole('radio', { name: /^Monthly/ }).check();
	await page.getByRole('button', { name: 'Save' }).click();

	await expect(page).toHaveURL(/\/members\/[0-9a-f-]{36}$/);
	await expect(page.getByText(/· Monthly$/)).toBeVisible();
	await expect(page.getByRole('heading', { name })).toBeVisible();
	await expect(page.getByText('98765 43210')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Call' })).toHaveAttribute(
		'href',
		'tel:+919876543210'
	);
	// WhatsApp opens a small menu: the chat itself, or a ready message.
	await page.getByRole('button', { name: 'WhatsApp options' }).click();
	await expect(page.getByRole('menuitem', { name: 'Open chat' })).toHaveAttribute(
		'href',
		'https://wa.me/919876543210'
	);
});

test('a kid needs a guardian before they can be saved', async ({ page }, testInfo) => {
	const name = `Kiran ${testInfo.project.name}`;
	await page.goto('/members/new');
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('Kids', { exact: true }).check();
	// Kids have no number or email of their own; their guardians do.
	await expect(page.getByLabel('Mobile number')).toHaveCount(0);
	await page.getByLabel('Usual batch').selectOption({ label: 'Evening' });
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('A kid needs a guardian')).toBeVisible();

	await page.getByLabel('Choose the guardian').selectOption({ label: 'Meera Mehta' });
	await page.getByLabel('Relation (for example: mother)').fill('mother');
	await page.getByRole('button', { name: 'Save' }).click();
	// A new member goes straight on to their fee plan, which can wait.
	await expect(page.getByRole('heading', { name: 'Set up plan' })).toBeVisible();
	await expect(page.getByText('Saved. Now choose how they pay.')).toBeVisible();
	await page.getByRole('link', { name: 'Skip for now' }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Meera Mehta', exact: true })).toBeVisible();
});

test('a wrong mobile number is pointed out next to the field', async ({ page }) => {
	await page.goto('/members/new');
	await page.getByLabel('Full name').fill('Typo Person');
	await page.getByLabel('Mobile number').fill('12345');
	await page.getByLabel('Usual batch').selectOption({ label: 'Morning' });
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Enter a 10-digit mobile number')).toBeVisible();
	await expect(page.getByLabel('Mobile number')).toHaveAttribute('aria-invalid', 'true');
});

test('members can be found by part of a name or a phone number', async ({ page }) => {
	await page.goto('/members');
	await page.getByLabel('Search by name or mobile').fill('mehta');
	await expect(page.getByRole('link', { name: /Meera Mehta/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /Neighbour Nair/ })).toHaveCount(0);
	await page.getByLabel('Search by name or mobile').fill('2222222');
	await expect(page.getByRole('link', { name: /Neighbour Nair/ })).toBeVisible();
});

test('an owner edits a member and keeps a private health note', async ({ page }) => {
	await page.goto('/members');
	await page.getByRole('link', { name: /Neighbour Nair/ }).click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Health notes (private)').fill('Mild asthma');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Mild asthma')).toBeVisible();
});

test('an adult’s emergency contact can be another member, whose page opens from the card', async ({
	page
}, testInfo) => {
	const name = `Contact Chandan ${testInfo.project.name}`;
	await page.goto('/members/new');
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('Usual batch').selectOption({ label: 'Evening' });
	await page.getByRole('button', { name: 'Add an emergency contact' }).click();
	const contact = page.getByRole('group', { name: 'Emergency contact', exact: true }).first();
	await contact.getByText('Someone else').click();
	// Typing a member's number offers to use that member instead.
	await contact.getByLabel('Emergency contact mobile').fill('9111111111');
	await expect(contact.getByText('Meera Mehta has this number')).toBeVisible();
	await contact.getByRole('button', { name: 'Use their details' }).click();
	await expect(contact.getByLabel('Choose the member')).toHaveValue(/.+/);
	await contact.getByLabel('Relation').fill('sister');
	// An emergency contact never becomes a kid's guardian, who could sign in to see them.
	await page.getByLabel('Kids', { exact: true }).check();
	await expect(page.getByLabel('Choose the guardian')).toHaveValue('');
	await page.getByLabel('Adults', { exact: true }).check();
	await expect(contact.getByLabel('Relation')).toHaveValue('sister');
	await page.getByRole('button', { name: 'Save' }).click();
	await page.waitForURL(/\/plan\?new/);
	await page.goto(page.url().replace(/\/plan.*/, ''));
	const card = page.locator('[data-slot=item]').filter({ hasText: 'sister · 91111 11111' });
	await expect(card.getByText('Member', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Meera Mehta', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Meera Mehta' })).toBeVisible();
});

test('a contact who is a member is pointed out, and can be linked', async ({ page }, testInfo) => {
	const name = `Check ${testInfo.project.name}`;
	await page.goto('/members/new');
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('Kids', { exact: true }).check();
	await page.getByLabel('Usual batch').selectOption({ label: 'Evening' });
	const guardian = page.getByRole('group', { name: 'Guardian', exact: true }).first();
	await guardian.getByLabel('Someone else').check();
	await guardian.getByLabel('Guardian name').fill('Meera');
	await guardian.getByLabel('Guardian mobile').fill('9111111111');
	await page.getByRole('button', { name: 'Save' }).click();
	await page.getByRole('link', { name: 'Skip for now' }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();

	await page.goto('/members/missing');
	await page.getByRole('radio', { name: /Contact is a member/ }).click();
	const row = page.getByRole('link', { name: new RegExp(name) });
	await expect(row).toContainText('Meera looks like the member Meera Mehta');
	await row.click();
	await page.getByRole('button', { name: 'Use their details' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('link', { name: 'Meera Mehta', exact: true })).toBeVisible();
	await page.goto('/members/missing');
	await expect(page.getByRole('link', { name: new RegExp(name) })).not.toContainText('looks like');
});

test('a kid keeps every guardian, and what is missing can be filled in', async ({
	page
}, testInfo) => {
	const name = `Tara ${testInfo.project.name}`;
	await page.goto('/members/new');
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('Kids', { exact: true }).check();
	await page.getByLabel('Usual batch').selectOption({ label: 'Evening' });
	const first = page.getByRole('group', { name: 'Guardian', exact: true }).first();
	await first.getByLabel('Someone else').check();
	await first.getByLabel('Guardian name').fill('Ravi Rao');
	await first.getByLabel('Guardian mobile').fill('9333333333');
	await page.getByRole('button', { name: 'Add another guardian' }).click();
	const second = page.getByRole('group', { name: 'Guardian 2' });
	await second.getByLabel('Someone else').check();
	await second.getByLabel('Guardian name').fill('Uma Rao');
	await second.getByLabel('Guardian mobile').fill('9444444444');
	await page.getByRole('button', { name: 'Save' }).click();
	await page.getByRole('link', { name: 'Skip for now' }).click();
	await expect(page.getByText('Ravi Rao')).toBeVisible();
	await expect(page.getByText('Uma Rao')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Call' }).first()).toHaveAttribute(
		'href',
		'tel:+919333333333'
	);

	await page.goto('/members');
	await page.getByRole('link', { name: 'Missing details' }).click();
	const row = page.getByRole('link', { name: new RegExp(name) });
	await expect(row).toContainText('Email');
	await row.click();
	await page
		.getByRole('group', { name: 'Guardian 2' })
		.getByLabel('Guardian email')
		.fill('uma@example.com');
	await page.getByRole('button', { name: 'Save' }).click();
	// Both are still there after an edit.
	await expect(page.getByText('Ravi Rao')).toBeVisible();
	await expect(page.getByText(/Uma Rao/)).toBeVisible();
	await expect(page.getByText(/uma@example.com/)).toBeVisible();
	await page.goto('/members/missing');
	await expect(page.getByRole('link', { name: new RegExp(name) })).not.toContainText('Email');
});
