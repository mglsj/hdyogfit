<script lang="ts">
	import DocumentSkeleton from '#lib/components/app/skeletons/DocumentSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MyReceiptsDetail from './MyReceiptsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.doc_receipt()} back="/my/fees" key={page.url.pathname}>
	{#snippet skeleton()}
		<DocumentSkeleton />
	{/snippet}
	<MyReceiptsDetail {params} />
</PageBoundary>
