<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreStudioContent from './MoreStudioContent.svelte';
</script>

<PageHeader title={m.studio_title()} back="/more" />
<PageBoundary shape="form">
	<MoreStudioContent />
</PageBoundary>
