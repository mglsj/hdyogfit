<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { formatDate } from '#lib/format.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPortalAttendance } from '../../portal.remote';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();

	const thisMonth = studioToday().slice(0, 7);
	const month = $derived.by(() => {
		const asked = page.url.searchParams.get('month');
		return asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
	});
	const record = $derived(await getPortalAttendance({ memberId: params.memberId, month }));

	function shift(by: number) {
		const [y, mo] = month.split('-').map(Number);
		const d = new Date(Date.UTC(y, mo - 1 + by, 1));
		return d.toISOString().slice(0, 7);
	}
	const title = $derived(
		formatDate(`${month}-01`, { weekday: undefined, day: undefined, month: 'long' })
	);
</script>

<PageHeader title={record.fullName} back="/" />

<nav class="mb-4 flex items-center justify-between gap-2" aria-label={m.portal_classes()}>
	<Button
		variant="outline"
		size="icon-lg"
		href="?month={shift(-1)}"
		aria-label={m.portal_previous_month()}
	>
		<ChevronLeft />
	</Button>
	<h2 class="text-lg font-semibold">{title}</h2>
	{#if month < thisMonth}
		<Button
			variant="outline"
			size="icon-lg"
			href="?month={shift(1)}"
			aria-label={m.portal_next_month()}
		>
			<ChevronRight />
		</Button>
	{:else}
		<span class="size-10"></span>
	{/if}
</nav>

<p class="mb-4 rounded-xl border bg-card p-4 text-center text-lg font-medium">
	{m.portal_month_summary({ present: record.present, absent: record.absent })}
</p>

<ul class="flex flex-col divide-y rounded-xl border bg-card">
	{#each record.days as day, i (i)}
		<li class="flex items-center justify-between gap-3 p-4">
			<span>
				<span class="block font-medium">{formatDate(day.date, { year: undefined })}</span>
				<span class="text-sm text-muted-foreground">{day.batchName}</span>
			</span>
			<span
				class={[
					'rounded-full px-3 py-1 text-sm font-medium',
					day.status === 'present'
						? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
						: 'bg-muted text-muted-foreground'
				]}
			>
				{day.status === 'present' ? m.portal_present() : m.portal_absent()}
			</span>
		</li>
	{:else}
		<li class="p-4 text-muted-foreground">{m.portal_no_classes()}</li>
	{/each}
</ul>
