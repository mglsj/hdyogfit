<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FinanceExpenseContent from './FinanceExpenseContent.svelte';
</script>

<PageHeader title={m.expense_title()} back="/finance" />
<PageBoundary shape="form">
	<FinanceExpenseContent />
</PageBoundary>
