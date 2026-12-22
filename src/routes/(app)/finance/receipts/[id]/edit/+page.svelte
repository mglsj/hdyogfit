<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import EditPayment from './EditPayment.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
</script>

<PageHeader title={m.pay_edit()} back="/finance/receipts/{params.id}" />
<PageBoundary key={page.url.pathname}>
	{#snippet skeleton()}
		<Skeleton class="mb-2 h-6 w-40" />
		<Skeleton class="mb-6 h-5 w-3/4" />
		<FormSkeleton fields={[m.pay_cash(), m.pay_upi(), m.pay_date(), m.pay_note()]} />
	{/snippet}
	<EditPayment {params} />
</PageBoundary>
