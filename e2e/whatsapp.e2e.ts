import { expect, test } from '@playwright/test';
import { addMember, signIn } from './fixtures';

test('owner previews a Hindi welcome before opening WhatsApp', async ({ page }) => {
	const name = 'Diya Sharma';
	const id = await addMember(name, 'Morning');
	await signIn(page, 'owner');
	await page.goto('/members/' + id);
	await page.getByRole('button', { name: 'WhatsApp options' }).click();
	await page.getByRole('menuitem', { name: 'Welcome', exact: true }).click();
	const dialog = page.getByRole('dialog');
	const message = dialog.getByRole('textbox');
	await expect(message).toHaveValue(/Welcome/i);
	const english = await message.inputValue();
	await dialog.getByText('हिंदी', { exact: true }).click();
	await expect(message).not.toHaveValue(english);
	await expect(message).toHaveValue(/स्वागत/);
	expect(await message.inputValue()).toContain(name);
	const link = dialog.getByRole('link', { name: 'Open WhatsApp' });
	await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\/919333333333\?text=/);
	expect(await link.getAttribute('href')).toContain(encodeURIComponent(name));
	await message.fill(name + ' & परिवार');
	await expect(link).toHaveAttribute(
		'href',
		'https://wa.me/919333333333?text=' + encodeURIComponent(name + ' & परिवार')
	);
});
