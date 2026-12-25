<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { Button } from '#lib/components/ui/button/index.js';
	import { goBack } from '#lib/navigation/history.svelte.ts';
	import { headerSlots } from '#lib/components/app/header-slot.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	let {
		title,
		tabTitle = title,
		back,
		eyebrow,
		actions
	}: {
		title: string;
		/** The name in the browser's tab and history, when the heading doesn't say which page it is. */
		tabTitle?: string;
		/** The page's parent, used when there is no earlier page in this tab to return to. */
		back?: string;
		/** A small line above the title, such as today's date. */
		eyebrow?: string;
		actions?: Snippet;
	} = $props();

	const slots = $derived(headerSlots());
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

<svelte:head>
	<title>{tabTitle} · {m.app_name()}</title>
</svelte:head>

<svelte:window onscroll={() => (scrolled = scrollY > 4)} />

<!-- Stays at the top while the page scrolls under it. -->
<header
	bind:clientHeight={height}
	class={cn(
		'page-header sticky top-0 z-30 -mx-[min(4vw,1rem)] mb-5 flex flex-wrap items-center gap-2 border-b bg-background/95 px-[min(4vw,1rem)] pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur transition-colors',
		// Beside the sidebar: a slim bar across the whole page area, not only the centred content.
		'md:mx-[calc(50%-var(--page-area)/2)] md:mb-6 md:min-h-14 md:w-(--page-area) md:rounded-t-xl md:px-4 md:py-2 lg:px-6',
		scrolled ? 'border-border' : 'border-transparent md:border-border'
	)}
>
	{@render slots.start?.()}
	{#if back}
		<Button
			href={back}
			onclick={onBack}
			variant="ghost"
			size="icon-lg"
			aria-label={m.back()}
			class="-ml-2 size-11 md:ml-0"
		>
			<ChevronLeft aria-hidden="true" class="size-6" />
		</Button>
	{/if}
	<div class="min-w-0 flex-[1_1_8rem] md:flex md:flex-wrap md:items-baseline md:gap-x-3">
		{#if eyebrow}<p class="text-muted-foreground md:order-1 md:text-sm">{eyebrow}</p>{/if}
		<h1 class="text-2xl font-semibold md:text-lg md:font-medium">{title}</h1>
	</div>
	{@render actions?.()}
	{@render slots.end?.()}
</header>
