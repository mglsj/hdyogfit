<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { Button } from '#lib/components/ui/button/index.js';
	import { goBack } from '#lib/navigation/history.svelte.ts';
	import { headerExtra } from '#lib/components/app/header-slot.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	let {
		title,
		back,
		eyebrow,
		actions
	}: {
		title: string;
		/** The page's parent, used when there is no earlier page in this tab to return to. */
		back?: string;
		/** A small line above the title, such as today's date. */
		eyebrow?: string;
		actions?: Snippet;
	} = $props();

	const extra = headerExtra();
	let height = $state(0);
	let scrolled = $state(false);

	// Other sticky things (the attendance status bar) sit just under the header.
	$effect(() => {
		document.documentElement.style.setProperty('--page-header-h', `${height}px`);
	});

	function onBack(event: MouseEvent) {
		// Let people open the parent in a new tab as with any link.
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		goBack(back!);
	}
</script>

<svelte:window onscroll={() => (scrolled = scrollY > 4)} />

<!-- Stays at the top while the page scrolls under it. -->
<header
	bind:clientHeight={height}
	class={cn(
		'page-header sticky top-0 z-30 -mx-[min(4vw,1rem)] mb-5 flex flex-wrap items-center gap-2 border-b bg-background/95 px-[min(4vw,1rem)] pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur transition-colors md:-mx-6 md:px-6 lg:-mx-8 lg:px-8',
		scrolled ? 'border-border' : 'border-transparent'
	)}
>
	{#if back}
		<Button
			href={back}
			onclick={onBack}
			variant="ghost"
			size="icon-lg"
			aria-label={m.back()}
			class="-ml-2"
		>
			<ChevronLeft aria-hidden="true" class="size-6" />
		</Button>
	{/if}
	<div class="min-w-0 flex-[1_1_8rem]">
		{#if eyebrow}<p class="text-muted-foreground">{eyebrow}</p>{/if}
		<h1 class="text-2xl font-semibold">{title}</h1>
	</div>
	{@render actions?.()}
	{@render extra?.()}
</header>
