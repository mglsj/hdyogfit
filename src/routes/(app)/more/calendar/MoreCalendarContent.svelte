<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import WhatsAppShare from '#lib/components/app/WhatsAppShare.svelte';
	import { kindLabel } from '#lib/components/app/labels.ts';
	import Section from '#lib/components/app/Section.svelte';
	import { changeText } from '#lib/components/app/schedule-text.ts';
	import { formatDate, formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { deleteException, getCalendar } from '../schedule.remote';

	type Batches = Awaited<ReturnType<typeof getCalendar>>['batches'];
	const batchName = (batches: Batches, id: string | null) =>
		id ? (batches.find((b) => b.id === id)?.name ?? '') : m.all_batches();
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

<Button href="/more/calendar/new" size="xl" class="mb-6 w-full">
	<Plus aria-hidden="true" data-icon="inline-start" />
	{m.calendar_add()}
</Button>

<PageBoundary>
	{#snippet skeleton()}
		<Section title={m.calendar_upcoming()}><RowSkeleton count={2} action /></Section>
		<Section title={m.calendar_week()}><RowSkeleton count={7} /></Section>
	{/snippet}
	{@const data = await getCalendar()}

	<Section title={m.calendar_upcoming()}>
		{#each data.exceptions as exception (exception.id)}
			<div class="flex flex-col gap-2">
				<Item.Root variant="outline" class="bg-card">
					<Item.Content>
						<Item.Title class="text-base">{formatDate(exception.date)}</Item.Title>
						<Item.Description class="text-foreground">
							{kindLabel[exception.kind]()} · {batchName(data.batches, exception.batchId)}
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
							<Trash aria-hidden="true" />
						</Button>
					</Item.Actions>
				</Item.Root>
				<WhatsAppShare
					label={m.wa_button()}
					build={(locale: 'en' | 'hi') => {
						const details = {
							date: formatDate(exception.date, { year: undefined }, locale),
							batch: exception.batchId
								? batchName(data.batches, exception.batchId)
								: m.home_whole_studio({}, { locale }),
							change: changeText(exception, locale),
							studio: data.studioName
						};
						return exception.reason
							? m.wa_schedule_reason({ ...details, reason: exception.reason }, { locale })
							: m.wa_schedule(details, { locale });
					}}
				/>
			</div>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.calendar_none()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</Section>

	<Section title={m.calendar_week()}>
		<Item.Group class="gap-0 divide-y rounded-xl border bg-card">
			{#each data.week as day (day.date)}
				<Item.Root role="listitem" class="flex flex-col items-start gap-1 p-4 text-base">
					<span class="font-medium">{formatDate(day.date, { year: undefined })}</span>
					{#each day.classes as session (session.batchId)}
						<span
							class={[
								'flex flex-wrap items-center gap-2 wrap-anywhere',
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
				</Item.Root>
			{/each}
		</Item.Group>
	</Section>
</PageBoundary>
