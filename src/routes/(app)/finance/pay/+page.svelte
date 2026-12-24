<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { page } from '$app/state';

	import { m } from '#lib/paraglide/messages.js';
	import FinancePayContent from './FinancePayContent.svelte';
	const party = $derived(
		page.url.searchParams.get('party')?.match(/^(family|member):[0-9a-f-]{36}$/)?.[0] ?? null
	);
</script>

<PageHeader title={m.pay_title()} back={party ? '/finance/pay' : '/finance'} />
<!-- Amounts typed for one payer must never carry over to another. -->
{#key party}<FinancePayContent {party} />{/key}
