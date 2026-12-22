<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MorePackagesContent from './MorePackagesContent.svelte';
</script>

<PageHeader title={m.money_prices()} back="/more" />
<PageBoundary>
	{#snippet skeleton()}
		<Section title={m.packages_title()}><RowSkeleton count={4} /></Section>
	{/snippet}
	<MorePackagesContent />
</PageBoundary>
