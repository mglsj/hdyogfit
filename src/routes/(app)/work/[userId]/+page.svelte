<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Check from '@lucide/svelte/icons/check';
	import AttendanceCalendar from '#lib/components/app/AttendanceCalendar.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { addDays, formatDate, formatMonth } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getTeacherMonth, getTeacherPay } from '../../teachers.remote';
	import type { PageProps } from './$types';

	/** A teacher's own attendance and pay: their own page, and the owners' view of it. */
	let { data, params }: PageProps = $props();

	const own = $derived(data.userId === params.userId);
	const today = studioToday();
	const thisMonth = today.slice(0, 7);
	/** As far ahead as owners can plan leave. */
	const last = addDays(today, 90);
	const month = $derived.by(() => {
		const asked = page.url.searchParams.get('month');
		return asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= last.slice(0, 7)
			? asked
			: thisMonth;
	});
	const monthQuery = $derived(getTeacherMonth({ userId: params.userId, month }));
	const record = $derived(monthQuery.current);
	/** Each batch is counted on its own. */
	let picked = $state<string>();
	const shown = $derived(record?.batches.find((b) => b.batchId === picked) ?? record?.batches[0]);
	// The name comes with any month; this one stays put while others load.
	const name = $derived(getTeacherMonth({ userId: params.userId, month: thisMonth }).current?.name);

	function showMonth(next: string) {
		void goto(`?month=${next}`, { replace: true, reset: false });
	}
</script>

<PageHeader
	title={own ? m.teacher_own_title() : (name ?? m.role_instructor_short())}
	back={own ? undefined : `/more/access/${params.userId}`}
/>

{#snippet standIns()}
	{#if record?.standIns.length}
		<Section title={m.teacher_stand_ins()}>
			{#each record.standIns as extra (`${extra.batchId} ${extra.date}`)}
				<Item.Root variant="outline" class="flex-nowrap bg-card">
					<Item.Content class="min-w-0">
						<Item.Title class="text-base">{extra.batchName}</Item.Title>
						<Item.Description>{m.teacher_instead_of({ name: extra.insteadOf })}</Item.Description>
					</Item.Content>
					<span class="shrink-0">{formatDate(extra.date, { year: undefined })}</span>
				</Item.Root>
			{/each}
		</Section>
	{/if}
{/snippet}

<Section title={m.nav_attendance()}>
	{#if record && record.batches.length > 1}
		<ToggleGroup.Root
			type="single"
			variant="outline"
			spacing={2}
			aria-label={m.form_batch()}
			class="max-w-full flex-wrap"
			bind:value={() => shown?.batchId ?? '', (value: string) => value && (picked = value)}
		>
			{#each record.batches as b (b.batchId)}
				<ToggleGroup.Item value={b.batchId} class="min-h-12 rounded-full px-4 text-base">
					{#if b.batchId === shown?.batchId}<Check aria-hidden="true" />{/if}
					{b.batchName}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	{/if}
	<PageBoundary key={month}>
		{#snippet skeleton()}<Skeleton class="h-6 w-48" />{/snippet}
		{@const loaded = await monthQuery}
		<p class="text-base">
			{#if shown}
				{#if loaded.batches.length === 1}{shown.batchName} ·{/if}
				{m.portal_month_summary({ present: shown.present, absent: shown.absent })}
			{:else}{m.teacher_no_batch()}{/if}
		</p>
	</PageBoundary>
	<AttendanceCalendar
		{month}
		{today}
		{last}
		days={record && (shown?.days ?? [])}
		onMonth={showMonth}
	/>
	{#if !own}<p class="text-muted-foreground">{m.teacher_mark_hint()}</p>{/if}
</Section>

{@render standIns()}

<Section title={m.teacher_pay()}>
	<PageBoundary key={params.userId}>
		{#snippet skeleton()}<RowSkeleton count={3} amount />{/snippet}
		{#each await getTeacherPay(params.userId) as pay (pay.id)}
			<Item.Root variant="outline" class="flex-nowrap bg-card">
				<Item.Content class="min-w-0">
					<Item.Title class="text-base">
						{pay.forMonth ? formatMonth(pay.forMonth) : ''}
					</Item.Title>
					<Item.Description>{m.teacher_paid_on({ date: formatDate(pay.paidOn) })}</Item.Description>
				</Item.Content>
				<span class="font-semibold tabular-nums">{formatRupees(pay.amountPaise)}</span>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.teacher_pay_none()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</PageBoundary>
</Section>
