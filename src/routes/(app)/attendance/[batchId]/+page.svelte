<script lang="ts">
	import { page } from '$app/state';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import RosterContent from './RosterContent.svelte';
	import type { PageProps } from './$types';
	let { data, params }: PageProps = $props();
	// Another day is another roster: start it fresh (skeleton) so nobody ticks the
	// previous day's list while the new one loads.
</script>

<PageBoundary
	shape="roster"
	title={m.attendance_title()}
	back="/attendance"
	key={`${params.batchId}:${page.url.searchParams.get('date') ?? ''}`}
	clientOnly
>
	<RosterContent {data} {params} />
</PageBoundary>
