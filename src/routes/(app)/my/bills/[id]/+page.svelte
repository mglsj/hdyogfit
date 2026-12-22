<script lang="ts">
	import DocumentSkeleton from '#lib/components/app/skeletons/DocumentSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MyBillsDetail from './MyBillsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.doc_bill()} back="/my/fees" key={page.url.pathname}>
	{#snippet skeleton()}
		<DocumentSkeleton />
	{/snippet}
	<MyBillsDetail {params} />
</PageBoundary>
