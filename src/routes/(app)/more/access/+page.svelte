<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreAccessContent from './MoreAccessContent.svelte';
</script>

<PageHeader title={m.access_title()} back="/more" />
<PageBoundary shape="list">
	<MoreAccessContent />
</PageBoundary>
