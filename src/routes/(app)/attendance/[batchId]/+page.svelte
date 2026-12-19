<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import RosterContent from './RosterContent.svelte';
	import type { PageProps } from './$types';
	let { data, params }: PageProps = $props();
</script>

<PageBoundary
	shape="roster"
	title={m.attendance_title()}
	back="/attendance"
	key={params.batchId}
	clientOnly
>
	<RosterContent {data} {params} />
</PageBoundary>
