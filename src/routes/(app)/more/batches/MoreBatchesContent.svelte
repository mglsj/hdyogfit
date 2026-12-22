<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { timingText } from '#lib/components/app/schedule-text.ts';
	import { eligibilityLabel } from '#lib/components/app/labels.ts';
	import { scheduleOn } from '#lib/domain/calendar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getBatches } from '../schedule.remote';
</script>

<PageBoundary>
	{#snippet skeleton()}
		<div class="flex flex-col gap-2"><RowSkeleton /></div>
	{/snippet}
	{@const data = await getBatches()}

	<div class="flex flex-col gap-2">
		{#each data.batches as batch (batch.id)}
			{@const timing = scheduleOn(batch, data.today) ?? batch.schedules.at(-1)}
			<Item.Root
				variant="outline"
				class={[
					'flex-nowrap bg-card',
					batch.activeUntil && batch.activeUntil < data.today && 'opacity-60'
				]}
			>
				{#snippet child({ props })}
					<a href="/more/batches/{batch.id}" {...props}>
						<Item.Content>
							<Item.Title class="text-lg">{batch.name}</Item.Title>
							{#if timing}<Item.Description class="text-base">
									{timingText(timing)}
								</Item.Description>{/if}
							<Item.Description>
								{[
									eligibilityLabel[batch.eligibility](),
									data.teachers.find((t) => t.userId === batch.instructorUserId)?.displayName,
									batch.capacity ? `${m.batch_capacity()}: ${batch.capacity}` : null
								]
									.filter(Boolean)
									.join(' · ')}
							</Item.Description>
						</Item.Content>
						<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
					</a>
				{/snippet}
			</Item.Root>
		{/each}
	</div>
</PageBoundary>

<Button href="/more/batches/new" size="xl" variant="outline" class="mt-4 w-full">
	<Plus aria-hidden="true" data-icon="inline-start" />
	{m.batch_add()}
</Button>
