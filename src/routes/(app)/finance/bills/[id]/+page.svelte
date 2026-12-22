<script lang="ts">
	import DocumentSkeleton from '#lib/components/app/skeletons/DocumentSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import FinanceBillsDetail from './FinanceBillsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.bill_title()} back="/finance" key={page.url.pathname}>
	{#snippet skeleton()}
		<DocumentSkeleton />
	{/snippet}
	<FinanceBillsDetail {params} />
</PageBoundary>
