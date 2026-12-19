<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';

	import FinanceReportsDetail from './FinanceReportsDetail.svelte';
	import { reportTitle } from '../tables';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHeader title={reportTitle[data.kind]()} back="/finance/reports" />
<PageBoundary shape="cards" key={page.url.pathname}>
	<FinanceReportsDetail {data} />
</PageBoundary>
