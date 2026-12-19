<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import WhatsAppShare from '#lib/components/app/WhatsAppShare.svelte';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import ReasonDialog from '#lib/components/app/ReasonDialog.svelte';
	import { pdfName } from '#lib/components/app/money.ts';
	import { receiptModel } from '#lib/components/app/documents.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cancelReceipt, getReceipt } from '../../money.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const receipt = $derived(await getReceipt(params.id));
	let voiding = $state(false);

	const doc = $derived(receiptModel(receipt));
</script>

<PageHeader
	title={receipt.receiptNumber}
	back="/finance/payer/{encodeURIComponent(receipt.party)}"
/>

{#if receipt.voidedAt}
	<Alert.Root variant="destructive" class="mb-4">
		<Alert.Description>{m.doc_voided({ reason: receipt.voidReason ?? '' })}</Alert.Description>
	</Alert.Root>
{/if}

<DocumentView {doc} fileName={pdfName(receipt.receiptNumber)} />

{#if !receipt.voidedAt}
	<div class="mt-4">
		<WhatsAppShare
			phone={receipt.phone}
			build={(locale: 'en' | 'hi') =>
				m.wa_receipt(
					{
						name: receipt.snapshot.payer,
						number: receipt.receiptNumber,
						amount: formatRupees(receipt.snapshot.total),
						date: formatDate(receipt.receivedOn, { weekday: undefined }, locale),
						studio: receipt.studio.name || 'Heeradhan YogFit'
					},
					{ locale }
				)}
		/>
	</div>
	<Button variant="ghost" class="mt-6 self-start text-destructive" onclick={() => (voiding = true)}>
		{m.doc_void()}
	</Button>
{/if}

<ReasonDialog
	bind:open={voiding}
	title={m.doc_void_title()}
	description={m.doc_void_text()}
	confirmLabel={m.doc_void()}
	destructive
	onconfirm={(reason: string) => cancelReceipt({ paymentId: params.id, reason })}
/>
