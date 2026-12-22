<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MoreAccessDetail from './MoreAccessDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.access_title()} back="/more/access" key={page.url.pathname}>
	{#snippet skeleton()}
		<div class="mb-6 flex items-center gap-2" aria-hidden="true">
			<Skeleton class="h-6 w-16 rounded-full" />
			<Skeleton class="h-5 w-48" />
		</div>
		<RowSkeleton count={2} detail={false} action />
	{/snippet}
	<MoreAccessDetail {params} />
</PageBoundary>
