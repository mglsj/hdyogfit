<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { StudioClass } from '#lib/server/services/schedule.ts';

	let { session, memberCount }: { session: StudioClass; memberCount?: number } = $props();

	const cancelled = $derived(session.status === 'cancelled');
	const badge = $derived(
		{
			scheduled: null,
			cancelled: m.class_cancelled(),
			rescheduled: m.class_rescheduled(),
			special: m.class_special()
		}[session.status]
	);
</script>

<Item.Root variant="outline" class={['bg-card', cancelled && 'opacity-70']}>
	<Item.Content>
		<Item.Title class={['text-lg', cancelled && 'line-through']}>{session.batchName}</Item.Title>
		<Item.Description class="text-base">
			{formatTime(session.startTime)} – {formatTime(session.endTime)}
			{#if memberCount !== undefined && !cancelled}· {memberCount === 1
					? m.members_one()
					: m.members_count({ count: memberCount })}{/if}
		</Item.Description>
		{#if session.reason}<Item.Description>{session.reason}</Item.Description>{/if}
	</Item.Content>
	{#if badge}
		<Item.Actions>
			<Badge variant={cancelled ? 'destructive' : 'secondary'}>{badge}</Badge>
		</Item.Actions>
	{/if}
</Item.Root>
