<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { receiptModel } from '#lib/components/app/documents.ts';
	import { pdfName } from '#lib/components/app/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getMyReceipt } from '../../portal.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const receipt = $derived(await getMyReceipt(params.id));
</script>

<PageHeader title={receipt.receiptNumber} back="/my/fees" />

{#if receipt.voidedAt}
	<Alert.Root variant="destructive" class="mb-4">
		<Alert.Description>{m.doc_voided({ reason: receipt.voidReason ?? '' })}</Alert.Description>
	</Alert.Root>
{/if}

<DocumentView doc={receiptModel(receipt)} fileName={pdfName(receipt.receiptNumber)} />
