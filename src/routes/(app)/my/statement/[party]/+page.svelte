<script lang="ts">
	import DocumentSkeleton from '#lib/components/app/skeletons/DocumentSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MyStatementDetail from './MyStatementDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageHeader title={m.portal_statement()} back="/my/fees" />
<PageBoundary key={page.url.pathname}>
	{#snippet skeleton()}
		<DocumentSkeleton />
	{/snippet}
	<MyStatementDetail {params} />
</PageBoundary>
