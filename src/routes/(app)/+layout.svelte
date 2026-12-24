<script lang="ts">
	import { onMount } from 'svelte';
	import { activateUser } from '#lib/attendance/device.ts';
	import { loadQueue, phoneStore } from '#lib/attendance/queue.ts';
	import { attendanceSync, currentSync } from './attendance/sync.svelte';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import NavUser from '#lib/components/app/NavUser.svelte';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import { cn } from '#lib/utils.js';
	import { m } from '#lib/paraglide/messages.js';
	import { isActive, navFor } from '#lib/components/app/nav.ts';
	import { setHeaderSlots } from '#lib/components/app/header-slot.ts';
	import { pageDirection } from '#lib/motion/direction.ts';
	import { scrollRestored, trackNavigation } from '#lib/navigation/history.svelte.ts';
	import NotificationBell from './notifications/NotificationBell.svelte';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	onMount(() => {
		const { userId } = data;
		const dispose = activateUser(userId, () => currentSync(userId)?.stop());
		if (loadQueue(phoneStore, userId).length) void attendanceSync(userId).flush();
		return dispose;
	});
	const items = $derived(navFor(data.role, data.userId));
	/** Where the highlight sits; -1 on a page outside the menu. */
	const at = $derived(items.findIndex((item) => isActive(item, page.url.pathname)));

	// Collapsed to icons: 48px buttons that fill shadcn's 3rem rail, so no padding beside them.
	const collapsedSection = 'group-data-[collapsible=icon]:px-0';
	const collapsedButton =
		'group-data-[collapsible=icon]:size-12! group-data-[collapsible=icon]:justify-center';

	trackNavigation(() => items.map((item) => item.href));
	// Every page header starts with the sidebar button; owners also get the bell.
	setHeaderSlots(() => ({ start: sidebarToggle, end: data.role === 'owner' ? bell : undefined }));

	const roleName = $derived(
		data.superadmin
			? m.role_superadmin_short()
			: data.role === 'owner'
				? m.role_owner_short()
				: data.role === 'instructor'
					? m.role_instructor_short()
					: m.role_client_short()
	);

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

	onNavigate((navigation) => {
		const { from, to, complete } = navigation;
		if (
			!document.startViewTransition ||
			!to ||
			from?.url.pathname === to.url.pathname ||
			matchMedia('(prefers-reduced-motion: reduce)').matches
		)
			return;

		const root = document.documentElement;
		root.dataset.going = pageDirection(
			from?.url.pathname ?? '/',
			to.url.pathname,
			items.map((item) => item.href),
			navigation.type === 'popstate' ? navigation.delta : undefined
		);

		// Release Kit once the old snapshot is captured. The new snapshot can include pending
		// boundaries; only a page going back to where it was scrolled waits a moment for its rows,
		// so it slides in already in place.
		const before = scrollY;
		return new Promise<void>((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await complete;
				await scrollRestored(350, () =>
					// Rows that came late fade in where they belong, rather than jump there.
					document.getElementById('main')?.animate({ opacity: [0, 1] }, 220)
				);
				// Keeps the old page where it was on screen while it fades.
				root.style.setProperty('--page-shift', `${scrollY - before}px`);
			});
		});
	});
</script>

{#snippet sidebarToggle()}
	<div class="hidden items-center gap-2 md:flex">
		<Sidebar.Trigger class="-ms-1 size-10" aria-label={m.sidebar_toggle()} />
		<Separator orientation="vertical" class="me-1 data-vertical:h-4 data-vertical:self-auto" />
	</div>
{/snippet}

{#snippet bell()}
	<NotificationBell />
{/snippet}

<a
	href="#main"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-background focus:p-3"
>
	{m.skip_to_main()}
</a>

<!-- Laid out like shadcn's dashboard-01: the page sits in a rounded panel beside the sidebar. -->
<Sidebar.Provider open={data.sidebarOpen}>
	<!-- Tablet and larger: sidebar. Phones use the bottom bar below instead. -->
	<Sidebar.Root variant="inset" collapsible="icon" class="hidden md:flex">
		<Sidebar.Header class={collapsedSection}>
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
			<Sidebar.Group class={collapsedSection}>
				<Sidebar.GroupContent>
					<nav aria-label={m.app_name()} data-sveltekit-preload-code="viewport">
						<div class="relative has-[a[data-active=true]:hover]:[&>.nav-pill]:opacity-90">
							<!-- The highlight: one box that moves, 3rem buttons with gap-1 between. -->
							<div
								aria-hidden="true"
								class="nav-pill absolute inset-x-0 top-0 h-12 rounded-md bg-primary group-data-[collapsible=icon]:w-12"
								class:opacity-0={at < 0}
								style:translate="0 {Math.max(at, 0) * 3.25}rem"
							></div>
							<Sidebar.Menu class="relative gap-1">
								{#each items as item (item.href)}
									{@const active = isActive(item, page.url.pathname)}
									<Sidebar.MenuItem>
										<Sidebar.MenuButton
											size="lg"
											isActive={active}
											tooltipContent={item.label()}
											class={[
												collapsedButton,
												'text-base data-active:bg-transparent! data-active:text-primary-foreground data-active:hover:text-primary-foreground data-active:active:text-primary-foreground [&_svg]:size-5'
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
						</div>
					</nav>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		</Sidebar.Content>
		<Sidebar.Footer class={collapsedSection}>
			<NavUser userId={data.userId} name={data.displayName} role={roleName} />
		</Sidebar.Footer>
	</Sidebar.Root>

	<Sidebar.Inset id="main" tabindex={-1} class="@container min-w-0">
		<div class="page-area flex flex-1 flex-col">
			<div
				class="@container mx-auto w-full max-w-3xl min-w-0 px-[min(4vw,1rem)] pt-1 pb-[calc(var(--nav-space)+2rem)] md:px-6 md:pt-0 lg:px-8 xl:max-w-4xl"
			>
				{@render children()}
			</div>
		</div>
	</Sidebar.Inset>
</Sidebar.Provider>

<!-- Phones: bottom bar, like WhatsApp -->
<nav
	data-sveltekit-preload-code="viewport"
	aria-label={m.app_name()}
	class="bottom-nav fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
>
	<!-- The highlight: one pill that moves, laid out like a tab so it sits behind the icons. -->
	<div
		aria-hidden="true"
		class="absolute inset-y-0 start-[env(safe-area-inset-left)] end-[env(safe-area-inset-right)] bottom-[env(safe-area-inset-bottom)]"
	>
		<div
			class="nav-pill flex h-full flex-col items-center justify-center gap-1 py-1 text-xs"
			class:opacity-0={at < 0}
			style:width="{100 / items.length}%"
			style:translate="{Math.max(at, 0) * 100}%"
		>
			<span class="h-8 w-full max-w-14 rounded-full bg-accent"></span>
			<span>&nbsp;</span>
		</div>
	</div>
	<ul class="relative flex">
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
					<span class="flex h-8 w-full max-w-14 items-center justify-center">
						<item.icon aria-hidden="true" class="size-6 max-w-full" />
					</span>
					<span class="max-w-full truncate px-0.5">{item.label()}</span>
				</a>
			</li>
		{/each}
	</ul>
</nav>
