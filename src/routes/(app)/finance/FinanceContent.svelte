<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import HandCoins from '@lucide/svelte/icons/hand-coins';
	import Lock from '@lucide/svelte/icons/lock';
	import Receipt from '@lucide/svelte/icons/receipt';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Sheet from '@lucide/svelte/icons/sheet';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import ReasonDialog from '#lib/components/app/ReasonDialog.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate, formatMonth } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getMoneyMonth, setMonthLock, undoExpense } from './money.remote';

	const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
	const month = $derived.by(() => {
		const asked = page.url.searchParams.get('month');
		return asked && MONTH.test(asked) ? asked : studioToday().slice(0, 7);
	});
	const monthQuery = $derived(getMoneyMonth(month));
	type Summary = Awaited<ReturnType<typeof getMoneyMonth>>['summary'];

	function shift(by: number) {
		const [y, mo] = month.split('-').map(Number);
		const d = new Date(Date.UTC(y, mo - 1 + by, 1));
		return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
	}
	const monthName = $derived(
		new Intl.DateTimeFormat(getLocale() === 'hi' ? 'hi-IN' : 'en-IN', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(`${month}-01T00:00:00Z`))
	);
	const isFuture = $derived(shift(1) > studioToday().slice(0, 7));

	let reopening = $state(false);
	let undoing = $state<string | null>(null);
	let undoOpen = $state(false);
	let lockBusy = $state(false);
	let lockProblem = $state<string | null>(null);

	async function lock() {
		lockBusy = true;
		lockProblem = null;
		try {
			await setMonthLock({ month, locked: true });
		} catch (e) {
			lockProblem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			lockBusy = false;
		}
	}

	const categoryName = (c: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? c.nameHi : c.nameEn;
</script>

{#snippet tiles(s?: Summary)}
	<div class="paired-grid mb-6 grid gap-2">
		{#snippet tile(label: string, amount: number | undefined, hint?: string | null, tone = '')}
			<div class="flex flex-col gap-1 rounded-xl border bg-card p-3">
				<span class="text-sm text-muted-foreground">{label}</span>
				{#if amount === undefined}<Skeleton class="my-1 h-6 w-24" />{:else}
					<span class="text-2xl font-semibold tabular-nums {tone}">{formatRupees(amount)}</span>
				{/if}
				{#if hint}<span class="text-xs text-muted-foreground">{hint}</span>
				{:else if hint === null}<Skeleton class="h-4 w-32" />{/if}
			</div>
		{/snippet}
		{@render tile(
			m.money_collected(),
			s?.collected,
			s
				? m.money_collected_split({
						cash: formatRupees(s.collectedCash),
						upi: formatRupees(s.collectedUpi)
					})
				: null
		)}
		{@render tile(m.money_earned(), s?.revenue)}
		{@render tile(m.money_expenses(), s?.expenses)}
		{@render tile(
			m.money_profit(),
			s?.profit,
			undefined,
			s && s.profit < 0 ? 'text-destructive' : ''
		)}
		{@render tile(m.money_cash(), s?.cash)}
		{@render tile(m.money_bank(), s?.bank)}
		{@render tile(
			m.money_dues(),
			s?.dues,
			undefined,
			s && s.dues > 0 ? 'text-amber-700 dark:text-amber-400' : ''
		)}
		{@render tile(m.money_credit(), s?.credit)}
	</div>
{/snippet}

<div class="mb-4 flex items-center justify-between gap-2 rounded-xl border bg-card p-1">
	<Button
		variant="ghost"
		size="icon-lg"
		class="size-11"
		href="/finance?month={shift(-1)}"
		aria-label={m.money_prev_month()}
	>
		<ChevronLeft aria-hidden="true" class="size-6" />
	</Button>
	<span class="flex flex-wrap items-center gap-2 text-lg font-semibold wrap-anywhere">
		{#if monthQuery.current?.locked}<Lock
				aria-hidden="true"
				class="size-4 text-muted-foreground"
			/>{/if}
		{monthName}
	</span>
	{#if isFuture}
		<span class="size-11"></span>
	{:else}
		<Button
			variant="ghost"
			size="icon-lg"
			class="size-11"
			href="/finance?month={shift(1)}"
			aria-label={m.money_next_month()}
		>
			<ChevronRight aria-hidden="true" class="size-6" />
		</Button>
	{/if}
</div>

<div class="paired-grid mb-6 grid gap-2">
	<Button size="xl" href="/finance/pay" class="min-h-16 flex-col gap-0.5 text-base">
		<HandCoins aria-hidden="true" class="size-6" />
		{m.money_record_payment()}
	</Button>
	<Button
		size="xl"
		variant="outline"
		href="/finance/expense"
		class="min-h-16 flex-col gap-0.5 text-base"
	>
		<Receipt aria-hidden="true" class="size-6" />
		{m.money_add_expense()}
	</Button>
</div>

<PageBoundary key={month}>
	{#snippet skeleton()}
		{@render tiles()}
		<Section title={m.money_who_owes()}><RowSkeleton detail={false} amount /></Section>
		<Section title={m.money_expenses_list()}><RowSkeleton amount /></Section>
	{/snippet}
	{@const data = await monthQuery}
	{@const s = data.summary}

	{@render tiles(s)}

	{#if data.reminders.length}
		<Section title={m.money_reminders()}>
			{#each data.reminders as r (r.id)}
				<Item.Root variant="outline" class="bg-card">
					<Item.Content>
						<Item.Title class="text-base">{r.title}</Item.Title>
						<Item.Description>
							{m.money_reminder_line({ day: r.dayOfMonth })}
							{#if r.amountPaise}· {formatRupees(r.amountPaise)}{/if}
						</Item.Description>
					</Item.Content>
					<Button variant="outline" href="/finance/expense?reminder={r.id}">
						{m.money_reminder_record()}
					</Button>
				</Item.Root>
			{/each}
		</Section>
	{/if}

	<Section title={m.money_who_owes()}>
		{#each data.owing as o (o.party)}
			<Item.Root variant="outline" class="flex-nowrap bg-card">
				{#snippet child({ props })}
					<a href="/finance/payer/{encodeURIComponent(o.party)}" {...props}>
						<Item.Content>
							<Item.Title class="text-base">{o.name}</Item.Title>
						</Item.Content>
						<span class="font-semibold text-amber-700 tabular-nums dark:text-amber-400">
							{formatRupees(o.due)}
						</span>
						<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
					</a>
				{/snippet}
			</Item.Root>
		{:else}
			<p class="text-muted-foreground">{m.money_nobody_owes()}</p>
		{/each}
		{#if data.owingCount > data.owing.length}
			<Button variant="ghost" href="/finance/pay" class="self-start">
				{m.money_more_owing({ count: data.owingCount - data.owing.length })}
			</Button>
		{/if}
	</Section>

	<Section title={m.money_expenses_list()}>
		{#each data.expenses as e (e.id)}
			<Item.Root variant="outline" class="bg-card {e.reversedAt ? 'opacity-60' : ''}">
				<Item.Content>
					<Item.Title class="text-base {e.reversedAt ? 'line-through' : ''}">
						{categoryName(e)}{e.payee ? ` · ${e.payee}` : ''}
					</Item.Title>
					<Item.Description>
						{formatDate(e.spentOn)} · {e.method === 'cash' ? m.method_cash() : m.method_bank()}
						{#if e.forMonth}· {m.expense_pay_for({ month: formatMonth(e.forMonth) })}{/if}
						{#if e.reversedAt}· {m.money_undone()}{/if}
					</Item.Description>
				</Item.Content>
				<div class="ml-auto flex items-center gap-2">
					<span class="font-semibold tabular-nums">{formatRupees(e.amountPaise)}</span>
					{#if !e.reversedAt && !data.locked}
						<Button
							variant="destructive"
							size="sm"
							onclick={() => ((undoing = e.id), (undoOpen = true))}
						>
							{m.money_undo()}
						</Button>
					{/if}
				</div>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.money_no_expenses()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</Section>

	{#if s.owners.length}
		<Section title={m.money_owners()}>
			{#each s.owners as o (o.userId)}
				<div class="rounded-xl border bg-card p-3">
					<p class="font-medium">{o.name}</p>
					<p class="text-muted-foreground">
						{m.money_owner_line({
							invested: formatRupees(o.invested),
							withdrawn: formatRupees(o.withdrawn)
						})}
					</p>
				</div>
			{/each}
		</Section>
	{/if}

	{#if data.locked}
		<Alert.Root class="mb-6">
			<Lock aria-hidden="true" />
			<Alert.Title>{m.money_locked()}</Alert.Title>
			<Alert.Description class="flex flex-col gap-3">
				<p>{m.money_locked_hint()}</p>
				<Button variant="outline" class="self-start" onclick={() => (reopening = true)}>
					{m.money_reopen()}
				</Button>
			</Alert.Description>
		</Alert.Root>
	{:else if month < studioToday().slice(0, 7)}
		<div class="mb-6 flex flex-col gap-2 rounded-xl border bg-card p-4">
			<p class="text-muted-foreground">{m.money_lock_hint()}</p>
			{#if lockProblem}
				<Alert.Root variant="destructive">
					<Alert.Description>{lockProblem}</Alert.Description>
				</Alert.Root>
			{/if}
			<Button variant="outline" size="lg" class="self-start" disabled={lockBusy} onclick={lock}>
				<Lock aria-hidden="true" data-icon="inline-start" />{m.money_lock()}
			</Button>
		</div>
	{/if}
</PageBoundary>

<Section title={m.money_tools()}>
	<div class="grid gap-2">
		<Button variant="outline" size="xl" href="/finance/reports" class="justify-start">
			<Sheet aria-hidden="true" data-icon="inline-start" />{m.dash_reports()}
		</Button>
		<Button variant="outline" size="xl" href="/finance/money" class="justify-start">
			<Landmark aria-hidden="true" data-icon="inline-start" />{m.money_owner_money()}
		</Button>
	</div>
</Section>

<ReasonDialog
	bind:open={reopening}
	title={m.money_reopen_title()}
	description={m.money_reopen_text()}
	confirmLabel={m.money_reopen()}
	onconfirm={(reason: string) => setMonthLock({ month, locked: false, reason })}
/>

<ReasonDialog
	bind:open={undoOpen}
	title={m.money_undo_expense_title()}
	description={m.money_undo_expense_text()}
	confirmLabel={m.money_undo()}
	destructive
	onconfirm={async (reason: string) => {
		await undoExpense({ expenseId: undoing!, reason, month });
		undoing = null;
	}}
/>
