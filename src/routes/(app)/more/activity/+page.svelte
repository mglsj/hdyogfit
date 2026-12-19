<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreActivityContent from './MoreActivityContent.svelte';
</script>

<PageHeader title={m.activity_title()} back="/more" />
<PageBoundary shape="list">
	<MoreActivityContent />
</PageBoundary>
