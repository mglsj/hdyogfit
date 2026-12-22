<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';

	import FinanceReportsDetail from './FinanceReportsDetail.svelte';
	import { reportTitle } from '../tables';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHeader title={reportTitle[data.kind]()} back="/finance/reports" />
<FinanceReportsDetail {data} />
