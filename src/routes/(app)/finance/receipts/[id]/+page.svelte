<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import FinanceReceiptsDetail from './FinanceReceiptsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.doc_receipt()} back="/finance" key={page.url.pathname}>
	<FinanceReceiptsDetail {params} />
</PageBoundary>
