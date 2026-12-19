<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MoreBatchesDetail from './MoreBatchesDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.batches_title()} back="/more/batches" key={page.url.pathname}>
	<MoreBatchesDetail {params} />
</PageBoundary>
