<script lang="ts">
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MembersPlanContent from './MembersPlanContent.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.plan_title()} back="/members/{params.id}" key={page.url.pathname}>
	{#snippet skeleton()}
		<FormSkeleton
			fields={[
				m.plan_kind(),
				m.plan_package(),
				m.plan_partner(),
				m.plan_start(),
				m.plan_custom_rate()
			]}
		/>
	{/snippet}
	<MembersPlanContent {params} />
</PageBoundary>
