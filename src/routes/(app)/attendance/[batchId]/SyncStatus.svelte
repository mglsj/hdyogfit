<script lang="ts">
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { attendanceSync } from '../sync.svelte';

	/** Whether this phone's ticks have reached the studio. Browser only: it reads this phone. */
	let { userId }: { userId: string } = $props();
	const sync = $derived(attendanceSync(userId));

	const savedAt = $derived(
		sync.lastSync
			? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
					sync.lastSync
				)
			: null
	);
</script>

<!-- Is everything saved? Always visible, in plain words. -->
<div
	class={cn(
		'roster-status sticky top-(--page-header-h) z-20 mb-4 flex flex-wrap items-center gap-3 border-b px-4 py-3 md:mx-0 md:rounded-xl md:border',
		sync.queue.length || !sync.online ? 'bg-amber-50 dark:bg-amber-950' : 'bg-background'
	)}
	role="status"
	aria-live="polite"
>
	{#if !sync.online}<CloudOff aria-hidden="true" class="size-5 shrink-0" />{/if}
	<div class="flex-1 text-base">
		{#if sync.queue.length}
			{#if sync.storageFailed}
				<p class="font-medium">{m.attendance_storage_failed()}</p>
			{/if}
			<p class="font-medium">
				{sync.queue.length === 1
					? m.attendance_waiting_one()
					: m.attendance_waiting({ count: sync.queue.length })}
			</p>
		{:else}
			<p class="font-medium">{m.attendance_all_saved()}</p>
		{/if}
		{#if savedAt}<p class="text-sm text-muted-foreground">
				{m.attendance_saved_at({ time: savedAt })}
			</p>{/if}
	</div>
	{#if sync.queue.length}
		<Button variant="outline" size="lg" onclick={() => sync.flush()} disabled={sync.sending}>
			<RefreshCw
				aria-hidden="true"
				class={cn(sync.sending && 'animate-spin')}
				data-icon="inline-start"
			/>
			{m.attendance_send_now()}
		</Button>
	{/if}
</div>

{#if sync.problems.length}
	<Alert.Root variant="destructive" class="mb-4">
		<Alert.Description class="flex flex-col gap-2 text-base">
			{#each sync.problems as p (p.opId)}
				<p>
					{p.result === 'review'
						? m.attendance_review({ name: p.fullName ?? '' })
						: p.detail === 'month_locked'
							? m.attendance_locked({ name: p.fullName ?? '' })
							: p.detail === 'before_joining' || p.detail === 'future_day'
								? `${m.attendance_rejected({ name: p.fullName ?? '' })} ${p.detail === 'future_day' ? m.err_future_day() : m.err_before_joining()}`
								: m.attendance_rejected({ name: p.fullName ?? '' })}
				</p>
			{/each}
			<Button variant="outline" class="self-start" onclick={() => sync.dismissProblems()}>
				{m.attendance_ok()}
			</Button>
		</Alert.Description>
	</Alert.Root>
{/if}
