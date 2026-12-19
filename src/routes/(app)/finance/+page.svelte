<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FinanceContent from './FinanceContent.svelte';
</script>

<PageHeader title={m.finance_title()} />
<PageBoundary shape="cards">
	<FinanceContent />
</PageBoundary>
