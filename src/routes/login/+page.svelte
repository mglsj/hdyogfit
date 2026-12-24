<script lang="ts">
	import { onMount } from 'svelte';
	import { clearDevice } from '#lib/attendance/device.ts';
	import GoogleButton from '#lib/components/app/GoogleButton.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	onMount(clearDevice);

	const errorMessage = $derived.by(() => {
		if (!data.error) return null;
		if (data.error.includes('revoked')) return m.login_error_revoked();
		if (data.error.includes('not_invited') || data.error.includes('unable_to_create_user')) {
			return m.login_error_not_invited();
		}
		return m.login_error_generic();
	});
</script>

<svelte:head>
	<title>{m.login_title()} · {m.app_name()}</title>
</svelte:head>

<main
	class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-8 p-6 text-center"
>
	<img
		src="/logo.webp"
		alt={m.app_name()}
		width="240"
		height="240"
		fetchpriority="high"
		class="h-auto w-60 max-w-full"
	/>
	<h1 class="text-lg text-muted-foreground">{m.login_subtitle()}</h1>

	{#if errorMessage}
		<Alert.Root variant="destructive" class="text-left">
			<CircleAlert aria-hidden="true" />
			<Alert.Description>{errorMessage}</Alert.Description>
		</Alert.Root>
	{/if}

	<form method="POST" class="w-full">
		{#if data.provider === 'local'}
			<Button type="submit" size="xl" class="w-full">{m.login_dev()}</Button>
		{:else}
			<GoogleButton />
		{/if}
	</form>
</main>
