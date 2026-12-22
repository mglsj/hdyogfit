<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MoreBatchesDetail from './MoreBatchesDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.batches_title()} back="/more/batches" key={page.url.pathname}>
	{#snippet skeleton()}
		<Section title={m.batch_change_timing()}>
			<div class="rounded-xl border p-4">
				<FormSkeleton
					fields={[m.batch_days(), m.batch_start(), m.batch_end(), m.batch_change_from()]}
				/>
			</div>
		</Section>
		<Section title={m.batch_details()}>
			<div class="rounded-xl border p-4">
				<FormSkeleton fields={[m.batch_name(), m.batch_eligibility(), m.batch_instructor()]} />
			</div>
		</Section>
	{/snippet}
	<MoreBatchesDetail {params} />
</PageBoundary>
