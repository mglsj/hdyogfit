<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreNoticesNewContent from './MoreNoticesNewContent.svelte';
</script>

<PageHeader title={m.notices_add()} back="/more/notices" />
<PageBoundary shape="form">
	<MoreNoticesNewContent />
</PageBoundary>
