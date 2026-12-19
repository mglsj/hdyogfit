<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MorePackagesDetail from './MorePackagesDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.money_prices()} back="/more/packages" key={page.url.pathname}>
	<MorePackagesDetail {params} />
</PageBoundary>
