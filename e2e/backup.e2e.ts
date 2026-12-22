import { expect, test } from '@playwright/test';
import { mainNav, signIn } from './fixtures';

test('superadmin downloads a locked studio backup', async ({ page }) => {
	await signIn(page, 'superadmin');
	await mainNav(page).getByRole('link', { name: 'More' }).click();
	await page.getByRole('link', { name: 'Backup', exact: true }).click();
	const pending = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download backup' }).click();
	const download = await pending;
	expect(download.suggestedFilename()).toMatch(/^hdyogfit-backup-\d{4}-\d{2}-\d{2}-\d{4}\.hyfbak$/);
	const stream = await download.createReadStream();
	let header = '';
	for await (const chunk of stream) {
		header += chunk.toString('ascii');
		if (header.length >= 7) break;
	}
	expect(header.slice(0, 7)).toBe('HYFBAK1');
});
