<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FamiliesDetail from './FamiliesDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.member_family()} back="/members" key={page.url.pathname}>
	{#snippet skeleton()}
		<Section title={m.family_members()}><RowSkeleton avatar /></Section>
	{/snippet}
	<FamiliesDetail {params} />
</PageBoundary>
