<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ClassLink from '#lib/components/app/ClassLink.svelte';
	import DayPicker from '#lib/components/app/DayPicker.svelte';
	import { addDays, formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { getTodayClasses } from './attendance.remote';
	import TeachersDay from './TeachersDay.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const today = studioToday();
	/** Only owners change an earlier day, or plan a teacher's leave ahead; teachers look back. */
	const owner = $derived(data.role === 'owner');
	const last = $derived(owner ? addDays(today, 90) : today);
	const day = $derived.by(() => {
		const asked = page.url.searchParams.get('date');
		return asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= last ? asked : today;
	});
	const past = $derived(day < today);
	const ahead = $derived(day > today);

	// Keep this list for opening offline, also when reached by an in-app link.
	onMount(() => {
		void globalThis.caches
			?.open('pages')
			.then((cache) => cache.add('/attendance'))
			.catch(() => {});
	});
</script>

<PageHeader title={m.attendance_title()} />
<DayPicker {day} {today} {last} />
<p class="mb-1 text-lg font-medium">{formatDate(day, { weekday: 'long' })}</p>
<p class="mb-4 text-muted-foreground">
	{ahead
		? m.attendance_ahead()
		: past && !owner
			? m.attendance_pick_past()
			: m.attendance_pick_class()}
</p>

{#if !ahead}
	<PageBoundary key={day}>
		{#snippet skeleton()}
			<div class="flex flex-col gap-2"><RowSkeleton count={2} note /></div>
		{/snippet}
		{@const list = await getTodayClasses(past ? day : undefined)}

		{#if list.day !== day}
			<!-- Opened without internet: the list kept from an earlier day. -->
			<p class="mb-2 text-muted-foreground">{formatDate(list.day, { weekday: 'long' })}</p>
		{/if}
		<div class="flex flex-col gap-2">
			{#each list.classes as session (session.batchId)}
				<ClassLink {session} date={past ? day : undefined} editable={owner || !past} />
			{:else}
				<Empty.Root class="border p-4">
					<Empty.Header>
						<Empty.Description class="text-base">
							{past ? m.attendance_no_classes_day() : m.home_no_classes()}
						</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{/each}
		</div>
	</PageBoundary>
{/if}

{#if owner}<TeachersDay {day} {ahead} />{/if}
