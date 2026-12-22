<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ClassMarking } from '#lib/server/services/attendance.ts';
	import type { StudioClass } from '#lib/server/services/schedule.ts';

	let {
		session,
		memberCount,
		marking,
		class: className
	}: {
		session: StudioClass;
		memberCount?: number;
		/** Shows whether attendance is still to be marked, half done or finished. */
		marking?: ClassMarking;
		class?: string;
	} = $props();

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

<Item.Root variant="outline" class={['bg-card', cancelled && 'opacity-70', className]}>
	<Item.Content>
		<Item.Title class={['text-lg', cancelled && 'line-through']}>{session.batchName}</Item.Title>
		<Item.Description class="text-base">
			{formatTime(session.startTime)} – {formatTime(session.endTime)}
			{#if memberCount !== undefined && !cancelled}· {memberCount === 1
					? m.members_one()
					: m.members_count({ count: memberCount })}{/if}
		</Item.Description>
		{#if marking && !cancelled}
			<p
				class={[
					'flex items-center gap-1.5 font-medium',
					marking.finished
						? 'text-emerald-700 dark:text-emerald-400'
						: 'text-amber-700 dark:text-amber-400'
				]}
			>
				{#if marking.finished}
					<CircleCheck aria-hidden="true" class="size-5 shrink-0" />
					{m.class_marked({ present: marking.present, total: marking.marked })}
				{:else}
					<CircleDashed aria-hidden="true" class="size-5 shrink-0" />
					{marking.marked ? m.class_part_marked({ count: marking.marked }) : m.class_to_mark()}
				{/if}
			</p>
		{/if}
		{#if session.reason}<Item.Description>{session.reason}</Item.Description>{/if}
	</Item.Content>
	{#if badge}
		<Item.Actions>
			<Badge variant={cancelled ? 'destructive' : 'secondary'}>{badge}</Badge>
		</Item.Actions>
	{/if}
</Item.Root>
