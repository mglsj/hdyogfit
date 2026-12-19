<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FamiliesDetail from './FamiliesDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="list" title={m.member_family()} back="/members" key={page.url.pathname}>
	<FamiliesDetail {params} />
</PageBoundary>
