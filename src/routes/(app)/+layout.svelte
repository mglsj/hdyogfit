<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '#lib/utils.js';
	import { m } from '#lib/paraglide/messages.js';
	import { isActive, navFor } from '#lib/components/app/nav.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	const items = $derived(navFor(data.role));
</script>

<div class="min-h-dvh md:flex">
	<!-- Tablet and larger: sidebar -->
	<aside
		class="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-2 border-r bg-sidebar p-4 md:flex"
	>
		<a href="/" class="mb-4 flex items-center gap-3 px-2">
			<img src="/icon-192.png" alt="" width="48" height="48" class="size-12 rounded-xl" />
			<span class="text-lg leading-tight font-semibold">{m.app_name()}</span>
		</a>
		<nav aria-label={m.app_name()} class="flex flex-col gap-1">
			{#each items as item (item.href)}
				{@const active = isActive(item, page.url.pathname)}
				<a
					href={item.href}
					aria-current={active ? 'page' : undefined}
					class={cn(
						'flex h-12 items-center gap-3 rounded-xl px-3 text-base font-medium transition-colors',
						active ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
					)}
				>
					<item.icon class="size-5" />
					{item.label()}
				</a>
			{/each}
		</nav>
	</aside>

	<main class="mx-auto w-full max-w-3xl min-w-0 flex-1 px-4 pt-4 pb-28 md:px-8 md:pt-8 md:pb-12">
		{@render children()}
	</main>

	<!-- Phones: bottom bar, like WhatsApp -->
	<nav
		aria-label={m.app_name()}
		class="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
	>
		<ul class="flex">
			{#each items as item (item.href)}
				{@const active = isActive(item, page.url.pathname)}
				<li class="min-w-0 flex-1">
					<a
						href={item.href}
						aria-current={active ? 'page' : undefined}
						class={cn(
							'flex min-h-16 flex-col items-center justify-center gap-1 py-1 text-xs font-medium',
							active ? 'text-primary' : 'text-muted-foreground'
						)}
					>
						<span
							class={cn(
								'flex h-8 w-full max-w-14 items-center justify-center rounded-full',
								active && 'bg-accent'
							)}
						>
							<item.icon class="size-6" />
						</span>
						<span class="max-w-full truncate px-0.5">{item.label()}</span>
					</a>
				</li>
			{/each}
		</ul>
	</nav>
</div>
