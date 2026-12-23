<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import './layout.css';
	import './motion.css';
	import { playIcons } from '#lib/motion/icons.ts';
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
<svelte:document onclickcapture={playIcons} />

{#if !online}
	<Alert.Root role="status" variant="destructive" class="rounded-none text-center">
		<Alert.Description class="text-base">{m.offline_banner()}</Alert.Description>
	</Alert.Root>
{/if}

{@render children()}

<Toaster position="top-center" richColors />
