<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreBatchesContent from './MoreBatchesContent.svelte';
</script>

<PageHeader title={m.batches_title()} back="/more" />
<MoreBatchesContent />
