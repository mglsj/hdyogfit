import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import GoogleButton from './GoogleButton.svelte';

// The values are Google's: https://developers.google.com/identity/branding-guidelines
it("follows Google's rules for its sign-in button", async () => {
	const screen = await render(GoogleButton);
	const button = screen.getByRole('button', { name: 'Sign in with Google' });
	await expect.element(button).toHaveAttribute('type', 'submit');
	expect(getComputedStyle(button.element())).toMatchObject({
		backgroundColor: 'rgb(255, 255, 255)',
		color: 'rgb(31, 31, 31)',
		borderTopColor: 'rgb(116, 119, 117)',
		borderTopWidth: '1px',
		fontWeight: '500'
	});

	await document.fonts.load('500 16px "Google Sans Variable"');
	expect(document.fonts.check('500 16px "Google Sans Variable"')).toBe(true);
	expect(getComputedStyle(button.element()).fontFamily).toContain('Google Sans');

	const logo = button.element().querySelector('img')!;
	await expect.poll(() => logo.naturalWidth).toBe(80);
	const { width, height } = logo.getBoundingClientRect();
	expect(width).toBe(24);
	expect(height).toBe(24);
	expect(button.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
});
