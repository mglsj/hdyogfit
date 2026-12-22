<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MyFeesContent from './MyFeesContent.svelte';
</script>

<PageHeader title={m.portal_fees_title()} back="/" />
<PageBoundary>
	{#snippet skeleton()}
		<div class="mb-6 flex flex-col gap-3 rounded-xl border bg-card p-4">
			<Skeleton class="h-6 w-1/2" />
			<div>
				<p class="text-sm text-muted-foreground">{m.portal_to_pay()}</p>
				<Skeleton class="my-1 h-8 w-32" />
			</div>
			<Skeleton class="h-10 w-full" />
		</div>
		<Section title={m.portal_bills()}><RowSkeleton amount /></Section>
		<Section title={m.portal_receipts()}><RowSkeleton count={2} amount /></Section>
	{/snippet}
	<MyFeesContent />
</PageBoundary>
