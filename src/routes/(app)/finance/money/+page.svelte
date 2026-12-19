<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FinanceMoneyContent from './FinanceMoneyContent.svelte';
</script>

<PageHeader title={m.move_title()} back="/finance" />
<PageBoundary shape="form">
	<FinanceMoneyContent />
</PageBoundary>
