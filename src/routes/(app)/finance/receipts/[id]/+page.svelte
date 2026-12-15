<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import ReasonDialog from '#lib/components/app/ReasonDialog.svelte';
	import { methodLabel, pdfName } from '#lib/components/app/money.ts';
	import type { DocumentModel } from '#lib/documents/render.ts';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cancelReceipt, getReceipt } from '../../money.remote';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	const receipt = $derived(await getReceipt(params.id));
	const plain = (date: string) => formatDate(date, { weekday: undefined });
	let voiding = $state(false);

	const doc = $derived.by<DocumentModel>(() => {
		const s = receipt.snapshot;
		return {
			heading: m.doc_receipt(),
			number: receipt.receiptNumber,
			numberLabel: m.doc_number(),
			date: plain(receipt.receivedOn),
			dateLabel: m.doc_date(),
			studio: {
				name: receipt.studio.name,
				lines: [receipt.studio.address, receipt.studio.phone].filter(Boolean)
			},
			toLabel: m.doc_received_from(),
			to: { name: s.payer, lines: s.members.length ? [s.members.join(', ')] : [] },
			columns: [m.doc_details(), m.doc_amount()],
			rows: [
				...s.bills.map((b) => ({
					label: m.doc_pays_bill({ number: b.number, date: plain(b.serviceFrom) }),
					amount: formatRupees(b.amount)
				})),
				...(s.credit > 0 ? [{ label: m.doc_kept_credit(), amount: formatRupees(s.credit) }] : [])
			],
			totals: [
				...s.legs.map((l) => ({ label: methodLabel[l.method](), amount: formatRupees(l.amount) })),
				{ label: m.doc_received(), amount: formatRupees(s.total), strong: true }
			],
			stamp: receipt.voidedAt
				? { text: m.doc_stamp_void(), tone: 'void' }
				: { text: m.doc_stamp_paid(), tone: 'paid' },
			notes: [
				...(s.note ? [s.note] : []),
				...(receipt.voidedAt ? [m.doc_voided({ reason: receipt.voidReason ?? '' })] : [])
			],
			footer: m.doc_footer(),
			pageLabel: (page: number, total: number) => m.doc_page({ page, total })
		};
	});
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
