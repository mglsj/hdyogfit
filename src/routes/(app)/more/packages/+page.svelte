<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MorePackagesContent from './MorePackagesContent.svelte';
</script>

<PageHeader title={m.money_prices()} back="/more" />
<PageBoundary shape="list">
	<MorePackagesContent />
</PageBoundary>
