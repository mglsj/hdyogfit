<!--
	The Google sign-in button, following https://developers.google.com/identity/branding-guidelines:
	Google's light theme, its own "G" and font. Everything is Google's 40px button scaled by 1.2,
	so keep the sizes in proportion if one changes. The "G" is cut from Google's button pack
	(signin-assets.zip) and must stay on white in its own colours.
-->
<script lang="ts">
	import googleG from '#lib/assets/google-g.png';
	import { m } from '#lib/paraglide/messages.js';
</script>

<button
	type="submit"
	data-slot="button"
	class="google-button w-full outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
	<img src={googleG} alt="" width="24" height="24" />
	{m.login_google()}
</button>

<style>
	/* Fetched only where this button is shown. */
	@font-face {
		font-family: 'Google Sans Variable';
		font-style: normal;
		font-display: swap;
		font-weight: 400 700;
		src: url('@fontsource-variable/google-sans/files/google-sans-latin-wght-normal.woff2')
			format('woff2');
		unicode-range: U+0000-00FF;
	}
	@font-face {
		font-family: 'Google Sans Variable';
		font-style: normal;
		font-display: swap;
		font-weight: 400 700;
		src: url('@fontsource-variable/google-sans/files/google-sans-devanagari-wght-normal.woff2')
			format('woff2');
		unicode-range: U+0900-097F, U+200C-200D;
	}

	.google-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
		min-height: 48px;
		padding: 11px 13.4px;
		border: 1px solid #747775;
		border-radius: 9999px;
		background: #fff;
		color: #1f1f1f;
		font:
			500 1.05rem / 1.5rem 'Google Sans Variable',
			sans-serif;
	}
	/* The background stays white, as the "G" must sit on white. */
	.google-button:hover {
		box-shadow:
			0 1px 2px rgb(60 64 67 / 0.3),
			0 1px 3px 1px rgb(60 64 67 / 0.15);
	}
</style>
