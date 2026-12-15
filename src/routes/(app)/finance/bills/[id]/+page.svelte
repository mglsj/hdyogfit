<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { billLabel, pdfName } from '#lib/components/app/money.ts';
	import type { DocumentModel } from '#lib/documents/render.ts';
	import { upiLink } from '#lib/documents/pdf.ts';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getBill } from '../../money.remote';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	const bill = $derived(await getBill(params.id));
	const plain = (date: string) => formatDate(date, { weekday: undefined });

	const doc = $derived<DocumentModel>({
		heading: m.doc_bill(),
		number: bill.number,
		numberLabel: m.doc_number(),
		date: plain(bill.issuedOn),
		dateLabel: m.doc_date(),
		studio: {
			name: bill.studio.name,
			lines: [bill.studio.address, bill.studio.phone].filter(Boolean)
		},
		toLabel: m.doc_bill_to(),
		to: {
			name: bill.payer.name,
			lines: [m.doc_for({ names: bill.snapshot.members.map((p) => p.fullName).join(', ') })]
		},
		columns: [m.doc_details(), m.doc_amount()],
		rows: [
			{
				label: billLabel(bill),
				detail: getLocale() === 'hi' ? bill.snapshot.package.nameHi : bill.snapshot.package.nameEn,
				amount: formatRupees(bill.total)
			}
		],
		totals: [
			{ label: m.doc_total(), amount: formatRupees(bill.total) },
			{ label: m.doc_paid(), amount: formatRupees(bill.paid) },
			{ label: m.doc_due(), amount: formatRupees(Math.max(bill.due, 0)), strong: true }
		],
		stamp:
			bill.due <= 0
				? { text: m.doc_stamp_paid(), tone: 'paid' }
				: { text: m.doc_stamp_due(), tone: 'due' },
		notes: bill.adjusted ? [m.doc_adjusted()] : [],
		qr:
			bill.due > 0 && bill.studio.upiId
				? {
						payload: upiLink({
							upiId: bill.studio.upiId,
							payee: bill.studio.upiName || bill.studio.name,
							amountPaise: bill.due,
							note: bill.number
						}),
						caption: m.doc_qr_caption({ amount: formatRupees(bill.due) })
					}
				: undefined,
		footer: m.doc_footer(),
		pageLabel: (page: number, total: number) => m.doc_page({ page, total })
	});

	const settlementText = (s: (typeof bill.settlements)[number]) =>
		s.source === 'credit'
			? m.doc_from_credit()
			: s.source === 'release'
				? m.doc_to_credit()
				: m.doc_open_receipt({ number: s.receiptNumber ?? '' });
</script>

<PageHeader title={billLabel(bill)} back="/finance/payer/{encodeURIComponent(bill.party)}" />

{#if bill.due > 0 && !bill.studio.upiId}
	<Alert.Root class="mb-4"><Alert.Description>{m.doc_no_upi()}</Alert.Description></Alert.Root>
{/if}

{#if bill.settlements.length}
	<Section title={m.doc_payments()}>
		{#each bill.settlements as s, i (i)}
			<Item.Root variant="outline" class="flex-nowrap bg-card">
				{#snippet child({ props })}
					{#if s.id && s.source !== 'credit' && s.source !== 'release'}
						<a href="/finance/receipts/{s.id}" {...props}>
							<Item.Content>
								<Item.Title class="text-base">{settlementText(s)}</Item.Title>
								{#if s.receivedOn}<Item.Description>{plain(s.receivedOn)}</Item.Description>{/if}
							</Item.Content>
							<span class="font-semibold tabular-nums">{formatRupees(s.amount)}</span>
							<ChevronRight class="size-5 shrink-0 text-muted-foreground" />
						</a>
					{:else}
						<div {...props}>
							<Item.Content>
								<Item.Title class="text-base">{settlementText(s)}</Item.Title>
							</Item.Content>
							<span class="font-semibold tabular-nums">{formatRupees(s.amount)}</span>
						</div>
					{/if}
				{/snippet}
			</Item.Root>
		{/each}
	</Section>
{/if}

<DocumentView {doc} fileName={pdfName(bill.number)} />
