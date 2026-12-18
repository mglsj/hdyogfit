<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import FileText from '@lucide/svelte/icons/file-text';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import UpiQr from '#lib/components/app/UpiQr.svelte';
	import { billLabel, billState, methodLabel, stateTone } from '#lib/components/app/money.ts';
	import { upiLink } from '#lib/documents/pdf.ts';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPortalFees } from '../portal.remote';

	const fees = $derived(await getPortalFees());

	const payLink = (amount: number, name: string) =>
		upiLink({
			upiId: fees.pay.upiId,
			payee: fees.pay.upiName || fees.pay.name,
			amountPaise: amount,
			note: name
		});
</script>

<PageHeader title={m.portal_fees_title()} back="/" />

{#each fees.accounts as account (account.party)}
	<section class="mb-6 flex flex-col gap-3 rounded-xl border bg-card p-4">
		<h2 class="text-lg font-semibold">{account.name}</h2>
		{#if account.due > 0}
			<div>
				<p class="text-sm text-muted-foreground">{m.portal_to_pay()}</p>
				<p class="text-3xl font-semibold text-amber-700 tabular-nums dark:text-amber-400">
					{formatRupees(account.due)}
				</p>
			</div>
			{#if fees.pay.upiId}
				<div class="flex flex-col items-center gap-2">
					<UpiQr
						payload={payLink(account.due, account.name)}
						label={m.portal_scan({ amount: formatRupees(account.due) })}
					/>
					<p class="text-center text-sm text-muted-foreground">
						{m.portal_scan({ amount: formatRupees(account.due) })}
					</p>
				</div>
				<Button size="xl" href={payLink(account.due, account.name)}>
					{m.portal_pay_upi({ amount: formatRupees(account.due) })}
				</Button>
				<p class="text-sm text-muted-foreground">{m.portal_pay_note()}</p>
			{:else}
				<p>{m.portal_ask_studio()}</p>
			{/if}
		{:else}
			<p class="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400">
				<CircleCheck aria-hidden="true" class="size-5" />{m.portal_all_paid()}
			</p>
		{/if}
		{#if account.credit > 0}
			<p class="text-muted-foreground">
				{m.portal_advance()}: <span class="tabular-nums">{formatRupees(account.credit)}</span>
			</p>
		{/if}
		<Button variant="outline" size="lg" href="/my/statement/{encodeURIComponent(account.party)}">
			<FileText aria-hidden="true" data-icon="inline-start" />{m.portal_see_statement()}
		</Button>
	</section>
{/each}

<Section title={m.portal_bills()}>
	{#each fees.bills as b (b.id)}
		<Item.Root variant="outline" class="bg-card">
			{#snippet child({ props })}
				<a href="/my/bills/{b.id}" {...props}>
					<Item.Content class="min-w-0">
						<Item.Title class="text-base">{billLabel(b)}</Item.Title>
						<Item.Description>{b.members.join(', ')}</Item.Description>
					</Item.Content>
					<span class="flex flex-col items-end gap-1">
						<span class="font-semibold tabular-nums">{formatRupees(b.total)}</span>
						<Badge class="rounded-full px-2 py-0.5 text-xs font-medium {stateTone[b.state]}">
							{billState[b.state]()}
						</Badge>
					</span>
					<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
				</a>
			{/snippet}
		</Item.Root>
	{:else}
		<Empty.Root class="border p-4">
			<Empty.Header>
				<Empty.Description class="text-base">{m.portal_no_bills()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/each}
</Section>

<Section title={m.portal_receipts()}>
	{#each fees.receipts as p (p.id)}
		<Item.Root variant="outline" class="bg-card {p.voidedAt ? 'opacity-60' : ''}">
			{#snippet child({ props })}
				<a href="/my/receipts/{p.id}" {...props}>
					<Item.Content class="min-w-0">
						<Item.Title class="text-base {p.voidedAt ? 'line-through' : ''}">
							{formatDate(p.receivedOn)}
						</Item.Title>
						<Item.Description>
							{p.receiptNumber} · {p.legs.map((l) => methodLabel[l.method]()).join(' + ')}
							{#if p.voidedAt}· {m.receipt_cancelled()}{/if}
						</Item.Description>
					</Item.Content>
					<span class="font-semibold tabular-nums">{formatRupees(p.totalPaise)}</span>
					<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
				</a>
			{/snippet}
		</Item.Root>
	{:else}
		<Empty.Root class="border p-4">
			<Empty.Header>
				<Empty.Description class="text-base">{m.portal_no_receipts()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/each}
</Section>
