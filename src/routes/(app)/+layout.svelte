<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '#lib/utils.js';
	import { m } from '#lib/paraglide/messages.js';
	import { isActive, navFor } from '#lib/components/app/nav.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	const items = $derived(navFor(data.role));
</script>

<a
	href="#main"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-background focus:p-3"
>
	{m.skip_to_main()}
</a>
<div class="min-h-dvh md:flex">
	<!-- Tablet and larger: sidebar -->
	<aside
		class="sticky top-0 hidden h-dvh w-64 max-w-[32vw] shrink-0 flex-col gap-2 overflow-y-auto border-r bg-sidebar p-4 md:flex"
	>
		<a href="/" class="mb-4 flex flex-wrap items-center gap-3 px-2">
			<img
				src="/icon-192.png"
				alt=""
				width="48"
				height="48"
				class="size-12 max-w-full rounded-xl"
			/>
			<span class="text-lg leading-tight font-semibold">{m.app_name()}</span>
		</a>
		<nav aria-label={m.app_name()} class="flex flex-col gap-1">
			{#each items as item (item.href)}
				{@const active = isActive(item, page.url.pathname)}
				<a
					href={item.href}
					aria-current={active ? 'page' : undefined}
					class={cn(
						'flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium transition-colors',
						active ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
					)}
				>
					<item.icon aria-hidden="true" class="size-5" />
					{item.label()}
				</a>
			{/each}
		</nav>
	</aside>

	<main
		id="main"
		tabindex="-1"
		class="@container mx-auto w-full max-w-3xl min-w-0 flex-1 px-[min(4vw,1rem)] pt-4 pb-[calc(var(--nav-space)+2rem)] md:px-6 md:pt-8 lg:px-8 xl:max-w-4xl"
	>
		{@render children()}
	</main>

	<!-- Phones: bottom bar, like WhatsApp -->
	<nav
		aria-label={m.app_name()}
		class="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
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
							<item.icon aria-hidden="true" class="size-6 max-w-full" />
						</span>
						<span class="max-w-full truncate px-0.5">{item.label()}</span>
					</a>
				</li>
			{/each}
		</ul>
	</nav>
</div>
