<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import HandCoins from '@lucide/svelte/icons/hand-coins';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import WhatsAppShare from '#lib/components/app/WhatsAppShare.svelte';
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import { statementModel } from '#lib/components/app/documents.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { billLabel, billState, methodLabel, stateTone } from '#lib/components/app/money.ts';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPayer, getStudio, giveRefund } from '../../money.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const [payer, studio] = $derived(await Promise.all([getPayer(params.party), getStudio()]));

	const today = studioToday();
	const statement = $derived(statementModel({ ...payer, studio }, today));
	let showStatement = $state(false);
	let refunding = $state(false);
	// One id per refund: a retry after a lost answer can't pay out twice.
	let refundOp = $state(crypto.randomUUID());
	let amount = $state('');
	let method = $state<'cash' | 'bank'>('cash');
	let reason = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);

	async function refund() {
		busy = true;
		problem = null;
		try {
			await giveRefund({ opId: refundOp, party: params.party, amount, method, reason });
			refundOp = crypto.randomUUID();
			refunding = false;
			amount = reason = '';
		} catch (e) {
			const body = (e as { body?: { code?: string; message?: string } }).body;
			problem = body?.message ?? m.something_wrong();
			if (body?.code === 'request_used') {
				refundOp = crypto.randomUUID();
				amount = '';
				await getPayer(params.party).refresh();
			}
		} finally {
			busy = false;
		}
	}
</script>

<PageHeader title={payer.name} back="/finance" />

{#if payer.members.length}
	<p class="-mt-3 mb-4 text-muted-foreground">
		{payer.members.map((p) => p.fullName).join(', ')}
	</p>
{/if}

<div class="paired-grid mb-4 grid gap-2">
	<div class="rounded-xl border bg-card p-3">
		<p class="text-sm text-muted-foreground">{m.pay_due_now()}</p>
		<p
			class="text-2xl font-semibold tabular-nums {payer.due > 0
				? 'text-amber-700 dark:text-amber-400'
				: ''}"
		>
			{formatRupees(payer.due)}
		</p>
	</div>
	<div class="rounded-xl border bg-card p-3">
		<p class="text-sm text-muted-foreground">{m.pay_credit_now()}</p>
		<p class="text-2xl font-semibold tabular-nums">{formatRupees(payer.credit)}</p>
	</div>
</div>

<div class="mb-6 flex flex-col gap-2">
	<Button size="xl" href="/finance/pay?party={encodeURIComponent(params.party)}">
		<HandCoins aria-hidden="true" data-icon="inline-start" />{m.money_record_payment()}
	</Button>
	{#if payer.due > 0}
		<WhatsAppShare
			phone={payer.phone}
			label={m.wa_dues_label()}
			build={(locale: 'en' | 'hi') => {
				const details = {
					name: payer.name,
					amount: formatRupees(payer.due),
					studio: studio.name || 'Heeradhan YogFit'
				};
				return studio.upiId
					? m.wa_dues_upi({ ...details, upi: studio.upiId }, { locale })
					: m.wa_dues(details, { locale });
			}}
		/>
	{/if}
	{#if payer.credit > 0}
		<Button size="lg" variant="outline" onclick={() => (refunding = true)}>
			{m.payer_refund()}
		</Button>
	{/if}
</div>

<Section title={m.payer_bills()}>
	{#each [...payer.bills].reverse() as b (b.id)}
		<Item.Root variant="outline" class="flex-nowrap bg-card">
			{#snippet child({ props })}
				<a href="/finance/bills/{b.id}" {...props}>
					<Item.Content>
						<Item.Title class="text-base">{billLabel(b)}</Item.Title>
						<Item.Description>
							{b.members.map((p) => p.fullName).join(', ')} · {b.number}
						</Item.Description>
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
				<Empty.Description class="text-base">{m.payer_no_bills()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/each}
</Section>

<Section title={m.payer_payments()}>
	{#each payer.payments as p (p.id)}
		<Item.Root variant="outline" class="flex-nowrap bg-card {p.voidedAt ? 'opacity-60' : ''}">
			{#snippet child({ props })}
				<a href="/finance/receipts/{p.id}" {...props}>
					<Item.Content>
						<Item.Title class="text-base {p.voidedAt ? 'line-through' : ''}">
							{formatDate(p.receivedOn)}
						</Item.Title>
						<Item.Description>
							{p.receiptNumber} ·
							{p.legs.map((l) => methodLabel[l.method]()).join(' + ')}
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
				<Empty.Description class="text-base">{m.payer_no_payments()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/each}
</Section>

<Section title={m.doc_statement()}>
	{#each payer.refunds as refund, i (i)}
		<div class="flex justify-between gap-2">
			<span>{m.statement_refund()} · {formatDate(refund.movedOn)}</span>
			<span class="tabular-nums">{formatRupees(refund.amountPaise)}</span>
		</div>
	{/each}
	<dl class="rounded-xl border bg-card p-3">
		{#each statement.totals as row (row.label)}
			<div class="flex justify-between gap-2 py-1">
				<dt>{row.label}</dt>
				<dd class="font-semibold tabular-nums">{row.amount}</dd>
			</div>
		{/each}
	</dl>
	{#if showStatement}
		<DocumentView doc={statement} fileName={`statement-${today}.pdf`} />
	{:else}
		<Button variant="outline" size="lg" onclick={() => (showStatement = true)}>
			{m.statement_view()}
		</Button>
	{/if}
</Section>

<AlertDialog.Root bind:open={refunding}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.payer_refund_title()}</AlertDialog.Title>
			<AlertDialog.Description class="text-base">
				{m.pay_credit_now()}: {formatRupees(payer.credit)}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<div class="flex flex-col gap-4">
			<div class="flex flex-col gap-2">
				<Label for="refund-amount">{m.payer_refund_amount()}</Label>
				<Input
					name="refund-amount"
					type="text"
					autocomplete="off"
					enterkeyhint="next"
					id="refund-amount"
					class="min-h-12 text-base"
					inputmode="decimal"
					bind:value={amount}
				/>
			</div>
			<Field.Set class="flex flex-col gap-2">
				<Field.Legend id="method-legend" class="mb-1 text-sm font-medium">
					{m.payer_refund_from()}
				</Field.Legend>
				<RadioGroup.Root
					class="paired-grid grid gap-2"
					aria-labelledby="method-legend"
					name="refund-method"
					value={method}
					onValueChange={(v) => (method = v === 'cash' ? 'cash' : 'bank')}
				>
					{#each ['cash', 'bank'] as const as option (option)}
						<Field.Label for="method-{option}" class="cursor-pointer bg-card text-base">
							<Field.Field orientation="horizontal" class="min-h-12">
								<RadioGroup.Item id="method-{option}" class="size-5" value={option} />{methodLabel[
									option
								]()}
							</Field.Field>
						</Field.Label>
					{/each}
				</RadioGroup.Root>
			</Field.Set>
			<div class="flex flex-col gap-2">
				<Label for="refund-reason">{m.reason_label()}</Label>
				<Input
					name="refund-reason"
					type="text"
					autocomplete="off"
					enterkeyhint="done"
					id="refund-reason"
					class="min-h-12 text-base"
					bind:value={reason}
				/>
			</div>
		</div>
		{#if problem}
			<Alert.Root variant="destructive">
				<Alert.Description>{problem}</Alert.Description>
			</Alert.Root>
		{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<Button
				aria-live="polite"
				class="min-h-12"
				disabled={busy || !amount.trim() || !reason.trim()}
				onclick={refund}
			>
				{busy ? m.saving() : m.payer_refund()}
			</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
