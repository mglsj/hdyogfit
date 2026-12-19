<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { onMount } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ClassCard from '#lib/components/app/ClassCard.svelte';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getTodayClasses } from './attendance.remote';

	// Keep this list for opening offline, also when reached by an in-app link.
	onMount(() => {
		void globalThis.caches
			?.open('pages')
			.then((cache) => cache.add('/attendance'))
			.catch(() => {});
	});
</script>

<PageHeader title={m.attendance_title()} />
<PageBoundary shape="cards">
	{@const today = await getTodayClasses()}

	<p class="mb-1 text-lg font-medium">{formatDate(today.today, { weekday: 'long' })}</p>
	<p class="mb-4 text-muted-foreground">{m.attendance_pick_class()}</p>

	<div class="flex flex-col gap-2">
		{#each today.classes as session (session.batchId)}
			{#if session.status === 'cancelled'}
				<ClassCard {session} />
			{:else}
				<a href="/attendance/{session.batchId}" class="relative block rounded-xl">
					<ClassCard {session} />
					<ChevronRight
						aria-hidden="true"
						class="pointer-events-none absolute top-1/2 right-4 size-6 -translate-y-1/2 text-muted-foreground"
					/>
				</a>
			{/if}
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.home_no_classes()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</div>
</PageBoundary>
