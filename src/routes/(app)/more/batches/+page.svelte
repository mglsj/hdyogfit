<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreBatchesContent from './MoreBatchesContent.svelte';
</script>

<PageHeader title={m.batches_title()} back="/more" />
<PageBoundary shape="list">
	<MoreBatchesContent />
</PageBoundary>
