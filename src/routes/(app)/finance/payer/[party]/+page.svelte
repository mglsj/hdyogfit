<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import HandCoins from '@lucide/svelte/icons/hand-coins';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import FinancePayerDetail from './FinancePayerDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary title={m.doc_account()} back="/finance" key={page.url.pathname}>
	{#snippet skeleton()}
		<div class="paired-grid mb-4 grid gap-2">
			{#each [m.pay_due_now(), m.pay_credit_now()] as label (label)}
				<div class="rounded-xl border bg-card p-3">
					<p class="text-sm text-muted-foreground">{label}</p>
					<Skeleton class="my-1 h-6 w-24" />
				</div>
			{/each}
		</div>
		<Button
			size="xl"
			href="/finance/pay?party={encodeURIComponent(params.party)}"
			class="mb-6 w-full"
		>
			<HandCoins aria-hidden="true" data-icon="inline-start" />{m.money_record_payment()}
		</Button>
		<Section title={m.payer_bills()}><RowSkeleton amount /></Section>
		<Section title={m.payer_payments()}><RowSkeleton count={2} amount /></Section>
	{/snippet}
	<FinancePayerDetail {params} />
</PageBoundary>
