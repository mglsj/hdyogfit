<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FinanceReportsFeesContent from './FinanceReportsFeesContent.svelte';
</script>

<PageHeader title={m.report_fees()} back="/finance/reports" />
<PageBoundary shape="cards">
	<FinanceReportsFeesContent />
</PageBoundary>
