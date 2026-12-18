<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getNotifications } from './notifications.remote';

	const notifications = getNotifications();
	const unread = $derived(notifications.current?.unread ?? 0);

	// Keep the count fresh while the app stays open.
	$effect(() => {
		const timer = setInterval(() => void notifications.refresh(), 5 * 60_000);
		return () => clearInterval(timer);
	});
</script>

{#if notifications.current}
	<Button
		href="/notifications"
		variant="ghost"
		size="icon-lg"
		class="relative"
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
{/if}
