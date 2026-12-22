<script lang="ts">
	import DocumentSkeleton from '#lib/components/app/skeletons/DocumentSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import FinanceReceiptsDetail from './FinanceReceiptsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.receipt_title()} back="/finance" key={page.url.pathname}>
	{#snippet skeleton()}
		<DocumentSkeleton />
	{/snippet}
	<FinanceReceiptsDetail {params} />
</PageBoundary>
