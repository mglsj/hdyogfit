<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import FinanceBillsDetail from './FinanceBillsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.doc_bill()} back="/finance" key={page.url.pathname}>
	<FinanceBillsDetail {params} />
</PageBoundary>
