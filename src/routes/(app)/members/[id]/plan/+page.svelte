<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MembersPlanContent from './MembersPlanContent.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageHeader title={m.plan_set_up()} back="/members/{params.id}" />
<PageBoundary shape="cards" key={page.url.pathname}>
	<MembersPlanContent {params} />
</PageBoundary>
