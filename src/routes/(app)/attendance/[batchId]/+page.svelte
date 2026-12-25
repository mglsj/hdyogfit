<script lang="ts">
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import DayPicker from '#lib/components/app/DayPicker.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { liveToday } from '#lib/attendance/today.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import PastRoster from './PastRoster.svelte';
	import RosterContent from './RosterContent.svelte';
	import SyncStatus from './SyncStatus.svelte';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	const now = liveToday();
	const today = $derived(now.day);
	/** An earlier day's class: owners correct it, teachers look at it. */
	const day = $derived.by(() => {
		const asked = page.url.searchParams.get('date');
		return asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < today ? asked : undefined;
	});
	// Stays put while another day's roster loads.
	let batchName = $state<string>();
</script>

<PageHeader
	title={batchName ?? m.attendance_title()}
	back="/attendance{day ? `?date=${day}` : ''}"
/>

<DayPicker day={day ?? today} {today} />
{#if browser}<SyncStatus userId={data.userId} />{/if}

{#if now.moved && !day}
	<Alert.Root role="status" class="mb-4">
		<Alert.Description class="text-base">{m.attendance_new_day()}</Alert.Description>
	</Alert.Root>
{/if}

<!-- Another day is another roster: start it fresh (skeleton) so nobody ticks the
     previous day's list while the new one loads. -->
<PageBoundary key={`${params.batchId}:${day ?? today}`} clientOnly>
	{#snippet skeleton()}
		<div aria-hidden="true">
			<Skeleton class="mb-4 h-5 w-48" />
			<Skeleton class="mb-3 h-6 w-32" />
			<div class="flex flex-col gap-2">
				{#each { length: 8 }, i (i)}
					<div class="flex min-h-16 items-center gap-3 rounded-xl border-2 bg-card px-4 py-3">
						<div class="flex-1"><Skeleton class={i % 2 ? 'h-5 w-2/5' : 'h-5 w-3/5'} /></div>
						<div class="size-11 rounded-full border-2 border-muted-foreground/40"></div>
					</div>
				{/each}
			</div>
		</div>
	{/snippet}
	{#if day && data.role !== 'owner'}
		<PastRoster batchId={params.batchId} {day} onname={(name: string) => (batchName = name)} />
	{:else}
		<RosterContent
			{data}
			{params}
			{day}
			{today}
			moved={now.moved}
			onday={(date: string) => now.follow(date)}
			onname={(name: string) => (batchName = name)}
		/>
	{/if}
</PageBoundary>
