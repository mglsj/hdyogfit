<script lang="ts">
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import { cn } from '#lib/utils.js';
	import { m } from '#lib/paraglide/messages.js';
	import { isActive, navFor } from '#lib/components/app/nav.ts';
	import { setHeaderExtra } from '#lib/components/app/header-slot.ts';
	import { trackNavigation } from '#lib/navigation/history.svelte.ts';
	import NotificationBell from './notifications/NotificationBell.svelte';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	const items = $derived(navFor(data.role));

	// Collapsed to icons: a full-size square button with the icon centred.
	const collapsedButton =
		'group-data-[collapsible=icon]:size-12! group-data-[collapsible=icon]:justify-center';

	trackNavigation(() => items.map((item) => item.href));
	// Owners get the notification bell at the top of every page.
	setHeaderExtra(() => (data.role === 'owner' ? bell : undefined));

	// Installed apps can stay open for days. Avoid a network check on every tap.
	let lastCheck = Date.now();
	afterNavigate(({ from, to }) => {
		if (
			!from ||
			from.url.pathname === to?.url.pathname ||
			!navigator.onLine ||
			!navigator.serviceWorker ||
			Date.now() - lastCheck < 60 * 60 * 1000
		)
			return;
		lastCheck = Date.now();
		void navigator.serviceWorker
			.getRegistration()
			.then((registration) => registration?.update())
			.catch(() => {});
	});

	onNavigate(({ from, to, complete }) => {
		if (
			!document.startViewTransition ||
			!to ||
			from?.url.pathname === to.url.pathname ||
			matchMedia('(prefers-reduced-motion: reduce)').matches
		)
			return;

		// Release Kit once the old snapshot is captured. The new snapshot can
		// include pending boundaries without waiting for their requests.
		return new Promise<void>((resolve) => {
			document.startViewTransition(() => {
				resolve();
				return complete;
			});
		});
	});
</script>

{#snippet bell()}
	<NotificationBell />
{/snippet}

<a
	href="#main"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-background focus:p-3"
>
	{m.skip_to_main()}
</a>

<!-- A wider icon rail than shadcn's 3rem, so collapsed buttons keep 48px touch targets. -->
<Sidebar.Provider open={data.sidebarOpen} style="--sidebar-width-icon: 4rem">
	<!-- Tablet and larger: sidebar. Phones use the bottom bar below instead. -->
	<Sidebar.Root collapsible="icon" class="hidden md:flex">
		<Sidebar.Header>
			<Sidebar.Menu>
				<Sidebar.MenuItem>
					<Sidebar.MenuButton size="lg" tooltipContent={m.app_name()} class={collapsedButton}>
						{#snippet child({ props })}
							<a href="/" {...props}>
								<img
									src="/icon-192.png"
									alt=""
									width="32"
									height="32"
									class="size-8 shrink-0 rounded-lg"
								/>
								<span
									class="text-base leading-tight font-semibold group-data-[collapsible=icon]:hidden"
								>
									{m.app_name()}
								</span>
							</a>
						{/snippet}
					</Sidebar.MenuButton>
				</Sidebar.MenuItem>
			</Sidebar.Menu>
		</Sidebar.Header>
		<Sidebar.Content>
			<Sidebar.Group>
				<Sidebar.GroupContent>
					<nav aria-label={m.app_name()} data-sveltekit-preload-code="viewport">
						<Sidebar.Menu class="gap-1">
							{#each items as item (item.href)}
								{@const active = isActive(item, page.url.pathname)}
								<Sidebar.MenuItem>
									<Sidebar.MenuButton
										size="lg"
										isActive={active}
										tooltipContent={item.label()}
										class={[
											collapsedButton,
											'text-base data-active:bg-primary data-active:text-primary-foreground data-active:hover:bg-primary/90 data-active:hover:text-primary-foreground data-active:active:bg-primary/90 data-active:active:text-primary-foreground [&_svg]:size-5'
										]}
									>
										{#snippet child({ props })}
											<a href={item.href} aria-current={active ? 'page' : undefined} {...props}>
												<item.icon aria-hidden="true" />
												<span class="group-data-[collapsible=icon]:hidden">{item.label()}</span>
											</a>
										{/snippet}
									</Sidebar.MenuButton>
								</Sidebar.MenuItem>
							{/each}
						</Sidebar.Menu>
					</nav>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		</Sidebar.Content>
		<Sidebar.Footer class="group-data-[collapsible=icon]:items-center">
			<Sidebar.Trigger class="size-10" aria-label={m.sidebar_toggle()} />
		</Sidebar.Footer>
		<Sidebar.Rail />
	</Sidebar.Root>

	<Sidebar.Inset
		id="main"
		tabindex={-1}
		class="@container mx-auto w-full max-w-3xl min-w-0 px-[min(4vw,1rem)] pt-1 pb-[calc(var(--nav-space)+2rem)] md:px-6 md:pt-4 lg:px-8 xl:max-w-4xl"
	>
		{@render children()}
	</Sidebar.Inset>
</Sidebar.Provider>

<!-- Phones: bottom bar, like WhatsApp -->
<nav
	data-sveltekit-preload-code="viewport"
	aria-label={m.app_name()}
	class="bottom-nav fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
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
