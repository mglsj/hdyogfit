<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import FinancePayerDetail from './FinancePayerDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.doc_account()} back="/finance" key={page.url.pathname}>
	<FinancePayerDetail {params} />
</PageBoundary>
