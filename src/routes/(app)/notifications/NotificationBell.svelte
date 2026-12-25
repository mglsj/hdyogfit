<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getUnreadCount } from './notifications.remote';

	const count = getUnreadCount();
	const unread = $derived(count.current ?? 0);

	// Keep the count fresh while the app stays open.
	$effect(() => {
		const timer = setInterval(() => {
			if (!document.hidden && navigator.onLine) void count.refresh().catch(() => {});
		}, 5 * 60_000);
		return () => clearInterval(timer);
	});
</script>

<Button
	href="/notifications"
	variant="ghost"
	size="icon-lg"
	class="relative size-11"
	aria-label={unread ? m.notifications_open({ count: unread }) : m.notifications_title()}
>
	<Bell aria-hidden="true" class="size-6" />
	{#if unread}
		<Badge
			aria-hidden="true"
			variant="destructive"
			class="absolute top-1 right-1 h-5 min-w-5 rounded-full bg-destructive px-1 font-semibold text-white tabular-nums"
		>
			{unread > 99 ? '99+' : unread}
		</Badge>
	{/if}
</Button>
