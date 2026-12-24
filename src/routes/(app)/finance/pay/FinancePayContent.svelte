<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Search from '@lucide/svelte/icons/search';
	import { goto } from '$app/navigation';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import LeaveGuard from '#lib/components/app/LeaveGuard.svelte';
	import PaymentAmounts from '#lib/components/app/PaymentAmounts.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { billLabel } from '#lib/components/app/money.ts';
	import { formatRupees, rupeesToPaise } from '#lib/domain/pricing.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPayer, savePayment, searchPayers } from '../money.remote';

	let { party }: { party: string | null } = $props();

	let text = $state('');
	const payerQuery = $derived(party ? getPayer(party) : null);
	const payer = $derived(payerQuery?.current);
	const openBills = $derived(payer?.bills.filter((b) => b.due > 0) ?? []);

	// One id per visit: if saving is retried after a lost answer, the same receipt comes back.
	let opId = $state(crypto.randomUUID());
	let cash = $state('');
	let upi = $state('');
	let receivedOn = $state(studioToday());
	let note = $state('');
	let choose = $state(false);
	let chosen = $state<string[]>([]);
	let busy = $state(false);
	let problem = $state<string | null>(null);

	const amount = (s: string) => (s.trim() ? rupeesToPaise(s) : 0);
	const cashPaise = $derived(amount(cash));
	const upiPaise = $derived(amount(upi));
	const valid = $derived(cashPaise !== null && upiPaise !== null);
	const total = $derived(valid ? cashPaise! + upiPaise! : 0);
	const dueNow = $derived(
		choose
			? openBills.filter((b) => chosen.includes(b.id)).reduce((s, b) => s + b.due, 0)
			: (payer?.due ?? 0)
	);

	async function save() {
		if (!party) return;
		busy = true;
		problem = null;
		try {
			const saved = await savePayment({
				opId,
				party,
				receivedOn,
				cash,
				upi,
				note,
				choose,
				billIds: choose ? chosen : []
			});
			await goto(`/finance/receipts/${saved.id}`, { replace: true });
		} catch (e) {
			const body = (e as { body?: { code?: string; message?: string } }).body;
			problem = body?.message ?? m.something_wrong();
			if (body?.code === 'request_used') {
				opId = crypto.randomUUID();
				chosen = [];
				choose = false;
				cash = upi = '';
				await payerQuery?.refresh();
			}
		} finally {
			busy = false;
		}
	}
</script>

{#if !party}
	<Section title={m.pay_who()}>
		<search class="relative">
			<Search
				aria-hidden="true"
				class="absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				name="search"
				autocomplete="off"
				inputmode="search"
				spellcheck={false}
				autocapitalize="none"
				autocorrect="off"
				enterkeyhint="search"
				type="search"
				class="min-h-12 pl-10 text-base"
				placeholder={m.pay_search()}
				aria-label={m.pay_search()}
				bind:value={text}
			/>
		</search>
		<PageBoundary>
			{#snippet skeleton()}<RowSkeleton count={6} amount />{/snippet}
			{#each await searchPayers(text) as p (p.party)}
				<Item.Root variant="outline" class="flex-nowrap bg-card">
					{#snippet child({ props })}
						<a href="/finance/pay?party={encodeURIComponent(p.party)}" {...props}>
							<Item.Content>
								<Item.Title class="text-base">{p.name}</Item.Title>
								{#if p.members.length > 1 || (p.members.length === 1 && p.members[0] !== p.name)}
									<Item.Description>{p.members.join(', ')}</Item.Description>
								{/if}
							</Item.Content>
							{#if p.due}
								<span
									class="text-right font-semibold text-amber-700 tabular-nums dark:text-amber-400"
								>
									{m.pay_owes({ amount: formatRupees(p.due) })}
								</span>
							{/if}
							<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
						</a>
					{/snippet}
				</Item.Root>
			{:else}
				<Empty.Root class="border p-4">
					<Empty.Header>
						<Empty.Description class="text-base">
							{text ? m.pay_no_results() : m.money_nobody_owes()}
						</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{/each}
		</PageBoundary>
	</Section>
{:else}
	<PageBoundary key={party}>
		{#snippet skeleton()}
			<div
				class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
			>
				<div>
					<Skeleton class="mb-2 h-6 w-40" />
					<p class="flex items-center gap-2 text-muted-foreground">
						{m.pay_due_now()}: <Skeleton class="h-5 w-16" />
					</p>
				</div>
				<Button variant="outline" href="/finance/pay">{m.pay_change()}</Button>
			</div>
		{/snippet}
		{@const payer = await getPayer(party)}
		<div
			class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
		>
			<div>
				<p class="text-lg font-semibold">{payer.name}</p>
				<p class="text-muted-foreground">
					{m.pay_due_now()}: <strong class="text-foreground">{formatRupees(payer.due)}</strong>
					{#if payer.credit > 0}· {m.pay_credit_now()}: {formatRupees(payer.credit)}{/if}
				</p>
			</div>
			<Button variant="outline" href="/finance/pay">{m.pay_change()}</Button>
		</div>
	</PageBoundary>

	<form
		class="flex flex-col gap-6"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<LeaveGuard pending={busy} />
		<PaymentAmounts bind:cash bind:upi bind:receivedOn>
			{#snippet hint()}
				{#if !payer}<!-- What they owe is still loading. -->
				{:else if total > 0 && total > dueNow}
					<p class="text-muted-foreground">
						{m.pay_extra({ amount: formatRupees(total - dueNow) })}
					</p>
				{:else if total > 0 && total < dueNow}
					<p class="text-muted-foreground">
						{m.pay_left({ amount: formatRupees(dueNow - total) })}
					</p>
				{/if}
			{/snippet}
		</PaymentAmounts>

		{#if openBills.length > 1}
			<Field.Set class="flex flex-col gap-2">
				<Field.Legend id="method-legend" class="mb-2 text-sm font-medium">
					{m.pay_bills()}
				</Field.Legend>
				<RadioGroup.Root
					class="paired-grid grid gap-2"
					aria-labelledby="method-legend"
					name="mode"
					value={choose ? 'choose' : 'auto'}
					onValueChange={(v) => (choose = v === 'choose')}
				>
					{#each [false, true] as const as option (option)}
						<Field.Label for="method-{option}" class="cursor-pointer bg-card text-base">
							<Field.Field orientation="horizontal" class="min-h-12">
								<RadioGroup.Item
									id="method-{option}"
									class="size-5"
									value={option ? 'choose' : 'auto'}
								/>{option ? m.pay_bills_choose() : m.pay_bills_auto()}
							</Field.Field>
						</Field.Label>
					{/each}
				</RadioGroup.Root>
				{#if choose}
					{#each openBills as b (b.id)}
						<Field.Label
							for="bill-{b.id}"
							class="flex min-h-12 w-full items-center gap-3 rounded-xl border bg-card px-3 py-2 text-base"
						>
							<Checkbox
								id="bill-{b.id}"
								name="billIds"
								value={b.id}
								checked={chosen.includes(b.id)}
								onCheckedChange={(on) =>
									(chosen = on ? [...chosen, b.id] : chosen.filter((id) => id !== b.id))}
							/>
							<span class="flex-1">
								<span class="block font-medium">{billLabel(b)}</span>
								<span class="text-sm text-muted-foreground">{b.number}</span>
							</span>
							<span class="font-semibold tabular-nums">{formatRupees(b.due)}</span>
						</Field.Label>
					{/each}
				{/if}
			</Field.Set>
		{/if}

		<Field.Field>
			<Field.Label for="note">
				{m.pay_note()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				name="note"
				type="text"
				autocomplete="off"
				enterkeyhint="done"
				id="note"
				class="min-h-12 text-base"
				bind:value={note}
			/>
		</Field.Field>

		{#if problem}
			<Alert.Root variant="destructive">
				<Alert.Description>{problem}</Alert.Description>
			</Alert.Root>
		{/if}

		<div
			class="save-bar sticky bottom-(--nav-space) z-30 bg-gradient-to-t from-background via-background to-transparent px-4 pt-4 pb-2 md:bottom-0"
		>
			<Button
				type="submit"
				aria-live="polite"
				size="xl"
				class="w-full"
				disabled={busy || !payer || !valid || total <= 0 || (choose && chosen.length === 0)}
			>
				{#if busy}<Spinner
						aria-hidden="true"
						data-icon="inline-start"
					/>{m.saving()}{:else}{m.pay_save({
						amount: formatRupees(total)
					})}{/if}
			</Button>
		</div>
	</form>
{/if}
