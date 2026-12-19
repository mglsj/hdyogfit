<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreBatchesNewContent from './MoreBatchesNewContent.svelte';
</script>

<PageHeader title={m.batch_new_title()} back="/more/batches" />
<PageBoundary shape="form">
	<MoreBatchesNewContent />
</PageBoundary>
