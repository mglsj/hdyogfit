<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import TableSkeleton from '#lib/components/app/skeletons/TableSkeleton.svelte';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import ExportButtons from '#lib/components/app/ExportButtons.svelte';
	import ReportTable from '#lib/components/app/ReportTable.svelte';
	import { financialYear } from '#lib/domain/ledger.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { formatDayMonth } from '#lib/format.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getMatrix, getReportOptions } from '../reports.remote';
	import YearSwitch from '../YearSwitch.svelte';
	import {
		matrixPrintTable,
		matrixScreenTable,
		matrixTable,
		matrixTotalsTable,
		monthLabel,
		type CellArgs,
		type SelectChange
	} from '../tables';

	const current = financialYear(studioToday());
	const params = $derived(page.url.searchParams);
	const fy = $derived(/^\d{4}-\d{2}$/.test(params.get('fy') ?? '') ? params.get('fy')! : current);
	const group = $derived((params.get('group') ?? '') as '' | 'junior' | 'senior');
	const batchId = $derived(params.get('batch') ?? '');
	const packageId = $derived(params.get('package') ?? '');

	type Matrix = Awaited<ReturnType<typeof getMatrix>>;
	const optionsQuery = getReportOptions();
	const options = $derived(optionsQuery.current ?? { batches: [], packages: [] });
	const filters = $derived({ fy, category: group, batchId, packageId });
	const matrixQuery = $derived(getMatrix(filters));
	const loaded = $derived(matrixQuery.current);

	const subtitle = $derived(
		[
			m.report_year({ fy }),
			group === 'junior' ? m.category_junior() : group === 'senior' ? m.category_senior() : null,
			options.batches.find((b) => b.id === batchId)?.name,
			(() => {
				const p = options.packages.find((x) => x.id === packageId);
				return p ? (getLocale() === 'hi' ? p.nameHi : p.nameEn) : null;
			})()
		]
			.filter(Boolean)
			.join(' · ')
	);

	function link(change: Record<string, string>) {
		const next = new URL(page.url.href);
		for (const [k, v] of Object.entries(change)) {
			if (v) next.searchParams.set(k, v);
			else next.searchParams.delete(k);
		}
		return `${next.pathname}${next.search}`;
	}
	const choose = (change: Record<string, string>) =>
		goto(link(change), { replace: true, reset: false });

	const tone: Record<string, string> = {
		paid: 'text-green-700 dark:text-green-400',
		partial: 'text-amber-700 dark:text-amber-400',
		due: 'font-semibold text-red-700 dark:text-red-400',
		upcoming: 'text-muted-foreground',
		break: 'text-muted-foreground italic'
	};

	// Bills behind a tapped month, when there is more than one.
	let picked = $state<{
		name: string;
		month: string;
		bills: Matrix['rows'][number]['cells'][number]['bills'];
	} | null>(null);
	const cellOf = (matrix: Matrix, memberId: unknown, month: string) =>
		matrix.rows.find((r) => r.memberId === memberId)?.cells.find((c) => c.month === month);
</script>

<div class="mb-4 flex flex-col gap-3">
	<YearSwitch {fy} {current} href={(next: string) => link({ fy: next })} />

	<ToggleGroup.Root
		aria-label={m.form_category()}
		type="single"
		variant="outline"
		value={group || 'all'}
		onValueChange={(v: string) => v && choose({ group: v === 'all' ? '' : v })}
		class="w-full"
	>
		<ToggleGroup.Item value="all" class="min-h-11 flex-1">{m.filter_all()}</ToggleGroup.Item>
		<ToggleGroup.Item value="junior" class="min-h-11 flex-1">
			{m.category_junior()}
		</ToggleGroup.Item>
		<ToggleGroup.Item value="senior" class="min-h-11 flex-1">
			{m.category_senior()}
		</ToggleGroup.Item>
	</ToggleGroup.Root>

	<div class="paired-grid grid gap-2">
		<div class="flex flex-col gap-1">
			<Label for="batch">{m.filter_batch()}</Label>
			<NativeSelect.Root
				name="batch"
				autocomplete="off"
				id="batch"
				class="min-h-11 w-full"
				value={batchId}
				onchange={(e: SelectChange) => choose({ batch: e.currentTarget.value })}
			>
				<NativeSelect.Option value="">{m.filter_all()}</NativeSelect.Option>
				{#each options.batches as b (b.id)}
					<NativeSelect.Option value={b.id}>{b.name}</NativeSelect.Option>
				{/each}
			</NativeSelect.Root>
		</div>
		<div class="flex flex-col gap-1">
			<Label for="package">{m.filter_package()}</Label>
			<NativeSelect.Root
				name="package"
				autocomplete="off"
				id="package"
				class="min-h-11 w-full"
				value={packageId}
				onchange={(e: SelectChange) => choose({ package: e.currentTarget.value })}
			>
				<NativeSelect.Option value="">{m.filter_all()}</NativeSelect.Option>
				{#each options.packages as p (p.id)}
					<NativeSelect.Option value={p.id}>
						{getLocale() === 'hi' ? p.nameHi : p.nameEn}
					</NativeSelect.Option>
				{/each}
			</NativeSelect.Root>
		</div>
	</div>

	<ExportButtons
		disabled={!loaded}
		tables={() => (loaded ? [matrixTable(loaded, subtitle), matrixTotalsTable(loaded)] : [])}
		pdf={loaded && (() => matrixPrintTable(loaded, subtitle))}
		fileName={`fee-sheet-${fy}${group ? `-${group}` : ''}`}
	/>
</div>
<LoadProblem of={optionsQuery} />

<PageBoundary key={JSON.stringify(filters)}>
	{#snippet skeleton()}<TableSkeleton />{/snippet}
	{@const matrix = await matrixQuery}
	{#if matrix.rows.length}
		<ReportTable table={matrixScreenTable(matrix)}>
			{#snippet cell({ column, row, text }: CellArgs)}
				{#if column.key.endsWith(':state') && text}
					{@const month = column.key.slice(0, 7)}
					{@const c = cellOf(matrix, row.id, month)}
					{#if c?.bills.length === 1}
						<Button
							variant="link"
							href="/finance/bills/{c.bills[0].id}"
							class="min-h-12 px-0 text-base underline underline-offset-4 {tone[c.state ?? '']}"
						>
							{text}
						</Button>
					{:else if c && c.bills.length > 1}
						<Button
							variant="link"
							type="button"
							class="min-h-12 px-0 text-base underline underline-offset-4 {tone[c.state ?? '']}"
							onclick={() => (picked = { name: String(row.name), month, bills: c.bills })}
						>
							{text} ({c.bills.length})
						</Button>
					{:else}
						<span class={tone[c?.state ?? '']}>{text}</span>
					{/if}
					{#if c?.date}
						<span class="block text-xs text-muted-foreground">{formatDayMonth(c.date)}</span>
					{/if}
				{:else}
					{text}
				{/if}
			{/snippet}
		</ReportTable>

		<h2 class="mt-6 mb-2 text-lg font-semibold">{m.row_totals()}</h2>
		<ReportTable table={matrixTotalsTable(matrix)} />
	{:else}
		<Empty.Root class="border p-4">
			<Empty.Header>
				<Empty.Description class="text-base">{m.report_empty()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/if}
</PageBoundary>

<Drawer.Root open={picked !== null} onOpenChange={(open) => !open && (picked = null)}>
	<Drawer.Content>
		{#if picked}
			<Drawer.Header>
				<Drawer.Title>
					{m.report_bills_for({ name: picked.name, month: monthLabel(picked.month, 'long') })}
				</Drawer.Title>
			</Drawer.Header>
			<div class="flex flex-col gap-2 p-4">
				{#each picked.bills as b (b.id)}
					<Button
						variant="outline"
						href="/finance/bills/{b.id}"
						class="min-h-12 justify-between text-base"
					>
						<span>{b.number}</span>
						<span class="tabular-nums">{formatRupees(b.total)}</span>
					</Button>
				{/each}
			</div>
		{/if}
	</Drawer.Content>
</Drawer.Root>
