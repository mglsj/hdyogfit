<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import AttendanceCalendar from '#lib/components/app/AttendanceCalendar.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { formatDate } from '#lib/format.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPortalAttendance } from '../../portal.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();

	const thisMonth = studioToday().slice(0, 7);
	const month = $derived.by(() => {
		const asked = page.url.searchParams.get('month');
		return asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
	});
	const record = $derived(await getPortalAttendance({ memberId: params.memberId, month }));
	/** The classes that were marked, newest first, with the batch they were in. */
	const marked = $derived(
		record.days.filter((d) => d.status === 'present' || d.status === 'absent').toReversed()
	);

	function showMonth(next: string) {
		void goto(`?month=${next}`, { replace: true, reset: false });
	}
</script>

<PageHeader title={record.fullName} back="/" />

<p class="mb-4 rounded-xl border bg-card p-4 text-center text-lg font-medium">
	{m.portal_month_summary({ present: record.present, absent: record.absent })}
</p>

<AttendanceCalendar {month} today={record.today} days={record.days} onMonth={showMonth} />

<h2 class="mt-6 mb-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase">
	{m.portal_classes()}
</h2>
<Item.Group class="gap-0 divide-y rounded-xl border bg-card">
	{#each marked as day (day.date)}
		<Item.Root
			role="listitem"
			class="flex flex-wrap items-center justify-between gap-3 p-4 text-base"
		>
			<span>
				<span class="block font-medium">{formatDate(day.date, { year: undefined })}</span>
				<span class="text-sm text-muted-foreground">{day.batchName}</span>
			</span>
			<Badge
				class={[
					'rounded-full px-3 py-1 text-sm font-medium',
					day.status === 'present'
						? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
						: 'bg-muted text-muted-foreground'
				]}
			>
				{day.status === 'present' ? m.portal_present() : m.portal_absent()}
			</Badge>
		</Item.Root>
	{:else}
		<Empty.Root role="listitem">
			<Empty.Description>{m.portal_no_classes()}</Empty.Description>
		</Empty.Root>
	{/each}
</Item.Group>
