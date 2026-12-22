<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPastRoster } from '../attendance.remote';

	/** A teacher looking back at one of their classes. Only owners can change it. */
	let { batchId, day, onname }: { batchId: string; day: string; onname: (name: string) => void } =
		$props();

	const roster = $derived(await getPastRoster({ batchId, date: day }));
	const present = $derived(roster.marks.filter((mark) => mark.status === 'present').length);

	$effect(() => onname(roster.batchName));
</script>

<p class="mb-3 text-muted-foreground">
	{formatTime(roster.startTime)} – {formatTime(roster.endTime)}
	{#if roster.finished}· {m.attendance_done()}{/if}
</p>

{#if roster.cancelled}
	<Alert.Root><Alert.Description>{m.class_cancelled()}</Alert.Description></Alert.Root>
{:else}
	{#if roster.marks.length}
		<p class="mb-2 text-lg font-medium">
			{m.attendance_count({ present, total: roster.marks.length })}
		</p>
	{/if}
	<p class="mb-3 text-muted-foreground">{m.attendance_look_only()}</p>
	<Item.Group class="gap-2">
		{#each roster.marks as mark (mark.memberId)}
			<Item.Root role="listitem" variant="outline" class="flex-nowrap bg-card">
				<Item.Content class="min-w-0">
					<Item.Title class="text-base">{mark.fullName}</Item.Title>
				</Item.Content>
				<Badge variant={mark.status === 'present' ? 'default' : 'outline'} class="text-sm">
					{mark.status === 'present' ? m.attcal_came() : m.attcal_missed()}
				</Badge>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.attendance_none_marked()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</Item.Group>
{/if}
