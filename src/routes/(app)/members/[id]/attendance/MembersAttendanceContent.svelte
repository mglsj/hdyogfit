<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import Lock from '@lucide/svelte/icons/lock';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import AttendanceCalendar from '#lib/components/app/AttendanceCalendar.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { fixAttendance, getMemberAttendance } from './attendance.remote';
	import type { PageProps } from './$types';

	let { data, params }: Pick<PageProps, 'data' | 'params'> = $props();

	/** Teachers look; only owners change a day. */
	const owner = $derived(data.role === 'owner');

	const thisMonth = studioToday().slice(0, 7);
	const month = $derived.by(() => {
		const asked = page.url.searchParams.get('month');
		return asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
	});
	const recordQuery = $derived(getMemberAttendance({ memberId: params.id, month }));
	const record = $derived(recordQuery.current);
	// The name comes with any month; this one stays put while others load.
	const fullName = $derived(
		getMemberAttendance({ memberId: params.id, month: thisMonth }).current?.fullName
	);

	let picked = $state<string | null>(null);
	let busy = $state(false);
	let problem = $state<string | null>(null);
	const pickedDay = $derived(picked ? record?.days.find((d) => d.date === picked) : undefined);

	function showMonth(next: string) {
		void goto(`?month=${next}`, { replace: true, reset: false });
	}

	async function fix(batchId: string, status: 'present' | 'absent') {
		if (!picked) return;
		busy = true;
		problem = null;
		try {
			await fixAttendance({
				memberId: params.id,
				date: picked,
				batchId,
				status,
				baseVersion: pickedDay?.version ?? 0
			});
			picked = null;
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
			// Show what is recorded now, in case someone else changed it.
			void getMemberAttendance({ memberId: params.id, month }).refresh();
		} finally {
			busy = false;
		}
	}
</script>

<PageHeader title={fullName ?? m.role_client_short()} back="/members/{params.id}" />

<h2 class="mb-1 text-lg font-semibold">{m.attcal_title()}</h2>
<PageBoundary key={month}>
	{#snippet skeleton()}<Skeleton class="mb-4 h-6 w-64" />{/snippet}
	{@const record = await recordQuery}
	<p class="mb-4 text-base text-muted-foreground">
		{m.portal_month_summary({ present: record.present, absent: record.absent })}
		{#if owner && !record.locked}· {m.attcal_tap_hint()}{/if}
	</p>

	{#if owner && record.locked}
		<Alert.Root class="mb-4">
			<Lock aria-hidden="true" />
			<Alert.Description>{m.attcal_fix_locked()}</Alert.Description>
		</Alert.Root>
	{/if}
</PageBoundary>

<AttendanceCalendar
	{month}
	today={studioToday()}
	days={record?.days}
	onMonth={showMonth}
	onPick={!owner || !record || record.locked
		? undefined
		: (date: string) => {
				problem = null;
				picked = date;
			}}
/>

<Drawer.Root
	open={picked !== null}
	onOpenChange={(open) => {
		if (!open) picked = null;
	}}
>
	<Drawer.Content>
		<div class="mx-auto w-full max-w-md p-4 pb-8">
			<Drawer.Header class="px-0">
				<Drawer.Title class="text-xl">
					{picked ? formatDate(picked, { year: undefined }) : ''}
				</Drawer.Title>
				<Drawer.Description class="text-base">
					{pickedDay?.classes.length ? m.attcal_fix_hint() : m.attcal_fix_none()}
				</Drawer.Description>
			</Drawer.Header>
			{#if problem}
				<Alert.Root class="mb-3" variant="destructive">
					<Alert.Description class="text-base">{problem}</Alert.Description>
				</Alert.Root>
			{/if}
			<Item.Group class="flex flex-col gap-4">
				{#each pickedDay?.classes ?? [] as option (option.batchId)}
					{@const here = pickedDay?.batchName === option.batchName}
					<Item.Root role="listitem" class="flex flex-col items-stretch gap-2 p-0 text-base">
						<span class="font-medium" id="class-{option.batchId}">{option.batchName}</span>
						<div
							class="paired-grid grid gap-2"
							role="group"
							aria-labelledby="class-{option.batchId}"
						>
							<Button
								size="xl"
								variant={here && pickedDay?.status === 'present' ? 'default' : 'outline'}
								disabled={busy}
								onclick={() => fix(option.batchId, 'present')}
							>
								{m.attcal_came()}
							</Button>
							<Button
								size="xl"
								variant={here && pickedDay?.status === 'absent' ? 'default' : 'outline'}
								disabled={busy}
								onclick={() => fix(option.batchId, 'absent')}
							>
								{m.attcal_missed()}
							</Button>
						</div>
					</Item.Root>
				{/each}
			</Item.Group>
		</div>
	</Drawer.Content>
</Drawer.Root>
