import { expect, test } from '@playwright/test';
import { choose, signIn } from './fixtures';

test('a superadmin makes a key for Claude, uses it and switches it off', async ({ page }, info) => {
	await signIn(page, 'superadmin');
	await page.goto('/more');
	await page.getByRole('link', { name: 'API keys' }).click();
	await page.getByRole('link', { name: 'Make a key' }).click();
	await page.getByRole('button', { name: 'Make a key' }).click();
	await expect(page.getByText('Enter a name.')).toBeVisible();

	const name = `Laptop ${info.project.name}`;
	await page.getByLabel('Name').fill(name);
	await page.getByRole('checkbox', { name: /Make changes/ }).check();
	await choose(page.getByLabel('Stops working after'), '30 days');
	await page.getByRole('button', { name: 'Make a key' }).click();
	await expect(page.getByText('Your key is ready')).toBeInViewport();
	const secret = await page.getByText(/^hdyog_\w+$/).innerText();

	// The commands to copy ask for the key, so it doesn't end up in the terminal's history.
	await expect(page.getByText(secret)).toHaveCount(1);
	await expect(page.getByText(/^\$key = .*-AsSecureString/)).toContainText('/mcp');

	const ask = async () => {
		const response = await page.request.post('/mcp', {
			headers: {
				authorization: `Bearer ${secret}`,
				accept: 'application/json, text/event-stream'
			},
			data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
		});
		return { status: response.status(), text: await response.text() };
	};
	const answer = await ask();
	expect(answer.status).toBe(200);
	expect(answer.text).toContain('record_payment');
	expect(answer.text).not.toContain('change_database');

	// Shown once: coming back to the page asks for a new key.
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByText(secret)).toHaveCount(0);
	await expect(page.getByText(name)).toBeVisible();
	await expect(page.getByText(`${secret.slice(0, 10)}… made by`)).toBeVisible();
	const on = page.getByRole('switch', { name: `${name} is on` });
	await expect(on).toBeChecked();
	await on.click();
	await expect(on).not.toBeChecked();
	await expect.poll(async () => (await ask()).status).toBe(401);

	await page.getByRole('button', { name: `Remove key: ${name}` }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove key' }).click();
	await expect(page.getByText(name)).toHaveCount(0);
	await page.goto('/more/activity');
	await expect(page.getByText('Removed an API key').first()).toBeVisible();
});
