<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate, formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { deleteException, getCalendar } from '../schedule.remote';

	const data = $derived(await getCalendar());
	const batchName = (id: string | null) =>
		id ? (data.batches.find((b) => b.id === id)?.name ?? '') : m.all_batches();
	const kindLabel = {
		holiday: m.kind_holiday,
		cancelled: m.kind_cancelled,
		rescheduled: m.kind_rescheduled,
		special: m.kind_special
	};
	let removing = $state<string | null>(null);

	async function remove(id: string) {
		removing = id;
		try {
			await deleteException(id);
		} finally {
			removing = null;
		}
	}
</script>

<PageHeader title={m.calendar_title()} back="/more" />

<Button href="/more/calendar/new" size="xl" class="mb-6 w-full">
	<Plus data-icon="inline-start" />
	{m.calendar_add()}
</Button>

<Section title={m.calendar_upcoming()}>
	{#each data.exceptions as exception (exception.id)}
		<Item.Root variant="outline" class="flex-nowrap bg-card">
			<Item.Content>
				<Item.Title class="text-base">{formatDate(exception.date)}</Item.Title>
				<Item.Description class="text-foreground">
					{kindLabel[exception.kind]()} · {batchName(exception.batchId)}
					{#if exception.startTime && exception.endTime}
						· {formatTime(exception.startTime)} – {formatTime(exception.endTime)}
					{/if}
				</Item.Description>
				{#if exception.reason}<Item.Description>{exception.reason}</Item.Description>{/if}
			</Item.Content>
			<Item.Actions>
				<Button
					variant="destructive"
					size="icon-lg"
					aria-label={m.remove()}
					disabled={removing === exception.id}
					onclick={() => remove(exception.id)}
				>
					<Trash />
				</Button>
			</Item.Actions>
		</Item.Root>
	{:else}
		<p class="rounded-xl border p-4 text-muted-foreground">{m.calendar_none()}</p>
	{/each}
</Section>

<Section title={m.calendar_week()}>
	<ul class="flex flex-col divide-y rounded-xl border bg-card">
		{#each data.week as day (day.date)}
			<li class="flex flex-col gap-1 p-4">
				<span class="font-medium">{formatDate(day.date, { year: undefined })}</span>
				{#each day.classes as session (session.batchId)}
					<span
						class={[
							'flex items-center gap-2',
							session.status === 'cancelled' && 'text-muted-foreground line-through'
						]}
					>
						{session.batchName} · {formatTime(session.startTime)}
						{#if session.status === 'cancelled'}<Badge variant="destructive">
								{m.class_cancelled()}
							</Badge>{/if}
						{#if session.status === 'rescheduled'}<Badge variant="secondary">
								{m.class_rescheduled()}
							</Badge>{/if}
						{#if session.status === 'special'}<Badge variant="secondary">
								{m.class_special()}
							</Badge>{/if}
					</span>
				{:else}
					<span class="text-muted-foreground">{m.home_no_classes()}</span>
				{/each}
			</li>
		{/each}
	</ul>
</Section>
