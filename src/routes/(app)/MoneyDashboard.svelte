<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import HandCoins from '@lucide/svelte/icons/hand-coins';
	import Sheet from '@lucide/svelte/icons/sheet';
	import { Button } from '#lib/components/ui/button/index.js';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getMoneyDashboard } from './home.remote';
	import { monthLabel } from './finance/reports/tables';

	type Money = Awaited<ReturnType<typeof getMoneyDashboard>>;

	// Both bars in the trend share one scale, so months compare honestly.
	const scale = (trend: Money['trend']) => {
		const top = Math.max(1, ...trend.flatMap((t) => [t.collected, t.expenses]));
		return (amount: number) => `${Math.max(0, (amount / top) * 100)}%`;
	};
</script>

<!-- One layout for both states: until the figures arrive only they are placeholders. -->
{#snippet dashboard(money?: Money)}
	{@const now = money?.month}
	<div class="paired-grid mb-6 grid gap-2 @2xl:grid-cols-3">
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
			now?.collected,
			now
				? m.money_collected_split({
						cash: formatRupees(now.collectedCash),
						upi: formatRupees(now.collectedUpi)
					})
				: null
		)}
		{@render tile(m.money_expenses(), now?.expenses)}
		{@render tile(
			m.dash_surplus(),
			now?.surplus,
			m.dash_surplus_hint(),
			now && now.surplus < 0 ? 'text-destructive' : ''
		)}
		{@render tile(
			m.money_dues(),
			now?.dues,
			undefined,
			now && now.dues > 0 ? 'text-amber-700 dark:text-amber-400' : ''
		)}
		{@render tile(m.dash_invested(), now?.invested)}
		{@render tile(m.money_credit(), now?.credit)}
	</div>

	<div class="mb-6 grid gap-2">
		<Button size="xl" href="/finance" class="justify-start">
			<HandCoins aria-hidden="true" data-icon="inline-start" />{m.dash_open_finance()}
		</Button>
		<Button size="xl" variant="outline" href="/finance/reports" class="justify-start">
			<Sheet aria-hidden="true" data-icon="inline-start" />{m.dash_reports()}
		</Button>
	</div>

	<Section title={m.dash_trend()}>
		<div class="rounded-xl border bg-card p-4">
			<div class="mb-3 flex flex-wrap gap-4 text-sm text-muted-foreground" aria-hidden="true">
				<span class="flex items-center gap-1.5">
					<span class="size-3 rounded-sm bg-(--series-1)"></span>{m.dash_received()}
				</span>
				<span class="flex items-center gap-1.5">
					<span class="size-3 rounded-sm bg-(--series-2)"></span>{m.dash_spent()}
				</span>
			</div>
			<ul class="flex flex-col gap-3">
				{#if money}
					{@const width = scale(money.trend)}
					{#each money.trend as t (t.month)}
						<li
							class="grid items-center gap-x-3 @sm:grid-cols-[4.5rem_minmax(0,1fr)]"
							aria-label="{monthLabel(t.month)}: {m.dash_received()} {formatRupees(
								t.collected
							)}, {m.dash_spent()} {formatRupees(t.expenses)}"
						>
							<span class="text-sm font-medium @sm:row-span-2">{monthLabel(t.month)}</span>
							<div
								class="flex items-center gap-2"
								title="{m.dash_received()} {formatRupees(t.collected)}"
							>
								<span class="h-2.5 rounded-r bg-(--series-1)" style:width={width(t.collected)}
								></span>
								<span class="max-w-[calc(100%-0.5rem)] shrink-0 text-xs tabular-nums">
									{formatRupees(t.collected)}
								</span>
							</div>
							<div
								class="mt-0.5 flex items-center gap-2"
								title="{m.dash_spent()} {formatRupees(t.expenses)}"
							>
								<span class="h-2.5 rounded-r bg-(--series-2)" style:width={width(t.expenses)}
								></span>
								<span
									class="max-w-[calc(100%-0.5rem)] shrink-0 text-xs text-muted-foreground tabular-nums"
								>
									{formatRupees(t.expenses)}
								</span>
							</div>
						</li>
					{/each}
				{:else}
					{#each { length: 6 }, i (i)}
						<li aria-hidden="true" class="flex items-center gap-3">
							<Skeleton class="h-4 w-16" />
							<Skeleton class={['h-6', i % 2 ? 'w-1/3' : 'w-1/2']} />
						</li>
					{/each}
				{/if}
			</ul>
			<Button
				href="/finance/reports/ledger"
				variant="link"
				class="mt-3 min-h-12 px-0 text-base underline"
			>
				{m.report_ledger()}
			</Button>
		</div>
	</Section>

	<Section title={m.dash_renewals()}>
		{#if money}
			{#each money.renewals as r (r.membershipId + r.id)}
				<MemberRow member={r} detail={m.home_renews_on({ date: formatDate(r.renewsOn) })} />
			{:else}
				<Empty.Root class="border p-4">
					<Empty.Header>
						<Empty.Description class="text-base">{m.dash_no_renewals()}</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{/each}
		{:else}<RowSkeleton count={2} avatar />{/if}
	</Section>
{/snippet}

<PageBoundary>
	{#snippet skeleton()}{@render dashboard()}{/snippet}
	{@render dashboard(await getMoneyDashboard())}
</PageBoundary>
