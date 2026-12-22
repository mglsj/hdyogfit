<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MorePackagesDetail from './MorePackagesDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.money_prices()} back="/more/packages" key={page.url.pathname}>
	{#snippet skeleton()}
		<Section title={m.price_change()}>
			<FormSkeleton
				fields={[`${m.per_class()} (₹)`, `${m.per_month()} (₹)`, m.price_effective()]}
			/>
		</Section>
		<Section title={m.price_history()}><RowSkeleton count={2} detail={false} amount /></Section>
	{/snippet}
	<MorePackagesDetail {params} />
</PageBoundary>
