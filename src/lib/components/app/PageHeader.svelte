<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let { title, back, actions }: { title: string; back?: string; actions?: Snippet } = $props();
</script>

<header class="mb-5 flex flex-wrap items-center gap-2">
	{#if back}
		<Button href={back} variant="ghost" size="icon-lg" aria-label={m.back()} class="-ml-2">
			<ChevronLeft aria-hidden="true" class="size-6" />
		</Button>
	{/if}
	<h1 class="min-w-0 flex-[1_1_8rem] text-2xl font-semibold">{title}</h1>
	{@render actions?.()}
</header>
