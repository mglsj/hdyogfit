<script lang="ts">
	import './layout.css';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	let online = $state(true);
</script>

<svelte:head>
	<title>{m.app_name()}</title>
</svelte:head>

<svelte:window bind:online />

{#if !online}
	<div role="status" class="bg-destructive px-4 py-2 text-center text-sm font-medium text-white">
		{m.offline_banner()}
	</div>
{/if}

{@render children()}

<Toaster position="top-center" richColors />
