<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Check from '@lucide/svelte/icons/check';
	import Lock from '@lucide/svelte/icons/lock';
	import AttendanceCalendar from '#lib/components/app/AttendanceCalendar.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { addDays, formatDate, formatMonth } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import TeacherMark from '../../TeacherMark.svelte';
	import { getClassTeachers, getTeacherMonth, getTeacherPay } from '../../teachers.remote';
	import type { PageProps } from './$types';

	/** A teacher's own attendance and pay: their own page, and the owners' view of it. */
	let { data, params }: PageProps = $props();

	const own = $derived(data.userId === params.userId);
	/** Teachers look; only owners change a day. */
	const owner = $derived(data.role === 'owner');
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

	/** The day being changed. */
	let day = $state<string | null>(null);
	let problem = $state<string | null>(null);
	const theirs = $derived(
		['present', 'absent', 'expected'].includes(
			shown?.days.find((d) => d.date === day)?.status ?? 'none'
		)
	);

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
				{#if owner && !loaded.locked}· {m.attcal_tap_hint()}{/if}
			{:else}{m.teacher_no_batch()}{/if}
		</p>
		{#if owner && shown && loaded.locked}
			<Alert.Root>
				<Lock aria-hidden="true" />
				<Alert.Description>{m.attcal_fix_locked()}</Alert.Description>
			</Alert.Root>
		{/if}
	</PageBoundary>
	<AttendanceCalendar
		{month}
		{today}
		{last}
		days={record && (shown?.days ?? [])}
		onMonth={showMonth}
		onPick={!owner || !shown || record?.locked
			? undefined
			: (date: string) => {
					problem = null;
					day = date;
				}}
	/>
</Section>

<Drawer.Root
	open={day !== null}
	onOpenChange={(open) => {
		if (!open) day = null;
	}}
>
	<Drawer.Content>
		<div class="mx-auto w-full max-w-md p-4 pb-8">
			<Drawer.Header class="px-0">
				<Drawer.Title class="text-xl">
					{day ? formatDate(day, { year: undefined }) : ''}
				</Drawer.Title>
				<Drawer.Description class="text-base">
					{#if day && !theirs}{m.teacher_no_class_day()}
					{:else if day && day > today}{m.attendance_ahead()}
					{:else}{m.attcal_fix_hint()}{/if}
				</Drawer.Description>
			</Drawer.Header>
			{#if problem}
				<Alert.Root class="mb-3" variant="destructive">
					<Alert.Description class="text-base">{problem}</Alert.Description>
				</Alert.Root>
			{/if}
			{#if day && theirs}
				<PageBoundary key={day}>
					{#snippet skeleton()}<Skeleton class="h-20 w-full" />{/snippet}
					{@const list = await getClassTeachers(day)}
					{@const c = list.classes.find((c) => c.batchId === shown?.batchId)}
					{#if c?.teacher}
						<div class="flex flex-col gap-4">
							<span class="font-medium">{c.batchName}</span>
							<TeacherMark
								{day}
								ahead={day > today}
								class={c}
								teacher={c.teacher}
								people={list.standIns}
								calendarOf={params.userId}
								wide
								onproblem={(message: string | null) => (problem = message)}
								onsaved={(status: 'present' | 'absent' | null) => {
									// Someone away may need another teacher chosen: stay open for that.
									if (status !== 'absent') day = null;
								}}
							/>
							{#if c.status === 'absent'}
								<Button size="xl" class="w-full" onclick={() => (day = null)}>{m.done()}</Button>
							{/if}
						</div>
					{/if}
				</PageBoundary>
			{/if}
		</div>
	</Drawer.Content>
</Drawer.Root>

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
