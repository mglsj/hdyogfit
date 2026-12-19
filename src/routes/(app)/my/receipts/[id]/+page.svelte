<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MyReceiptsDetail from './MyReceiptsDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.doc_receipt()} back="/my/fees" key={page.url.pathname}>
	<MyReceiptsDetail {params} />
</PageBoundary>
