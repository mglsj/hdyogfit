<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import TableSkeleton from '#lib/components/app/skeletons/TableSkeleton.svelte';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import ExportButtons from '#lib/components/app/ExportButtons.svelte';
	import ReportTable from '#lib/components/app/ReportTable.svelte';
	import { financialYear } from '#lib/domain/ledger.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getReport, getReportOptions } from '../reports.remote';
	import YearSwitch from '../YearSwitch.svelte';
	import {
		periodText,
		reportTable,
		type CellArgs,
		type InputChange,
		type SelectChange
	} from '../tables';
	import type { PageProps } from './$types';

	let { data }: Pick<PageProps, 'data'> = $props();
	const kind = $derived(data.kind);

	// Which filters each register offers.
	const uses = $derived({
		dates: ['payments', 'expenses', 'daybook', 'capital', 'attendance'].includes(kind),
		year: kind !== 'dues',
		people: kind === 'attendance' || kind === 'plans',
		package: kind === 'plans',
		method: kind === 'payments' || kind === 'expenses',
		expenseKind: kind === 'expenses'
	});

	const current = financialYear(studioToday());
	const params = $derived(page.url.searchParams);
	const get = (key: string) => params.get(key) ?? '';
	const fy = $derived(/^\d{4}-\d{2}$/.test(get('fy')) ? get('fy') : current);
	const yearStart = $derived(`${fy.slice(0, 4)}-04-01`);
	const yearEnd = $derived(`${Number(fy.slice(0, 4)) + 1}-03-31`);
	const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
	const from = $derived(uses.dates && valid(get('from')) ? get('from') : yearStart);
	const to = $derived(uses.dates && valid(get('to')) ? get('to') : yearEnd);
	const group = $derived(uses.people ? (get('group') as '' | 'junior' | 'senior') : '');
	const batchId = $derived(uses.people ? get('batch') : '');
	const packageId = $derived(uses.package ? get('package') : '');
	const method = $derived(uses.method ? (get('method') as '' | 'cash' | 'upi' | 'bank') : '');
	const expenseKind = $derived(uses.expenseKind ? get('kind') : '');

	const optionsQuery = getReportOptions();
	const options = $derived(optionsQuery.current ?? { batches: [], packages: [], expenseKinds: [] });
	const filters = $derived({
		kind,
		fy,
		from,
		to,
		category: group,
		batchId,
		packageId,
		method,
		expenseKind
	});
	const reportQuery = $derived(getReport(filters));
	const named = (x: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? x.nameHi : x.nameEn;

	const subtitle = $derived(
		[
			kind === 'dues' ? null : uses.dates ? periodText(from, to) : m.report_year({ fy }),
			group === 'junior' ? m.category_junior() : group === 'senior' ? m.category_senior() : null,
			options.batches.find((b) => b.id === batchId)?.name,
			(() => {
				const p = options.packages.find((x) => x.id === packageId);
				return p ? named(p) : null;
			})(),
			method ? { cash: m.method_cash, upi: m.method_upi, bank: m.method_bank }[method]() : null,
			(() => {
				const k = options.expenseKinds.find((x) => x.code === expenseKind);
				return k ? named(k) : null;
			})()
		]
			.filter(Boolean)
			.join(' · ')
	);
	const table = $derived(reportQuery.current && reportTable(reportQuery.current, subtitle));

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
	// A new year starts from its own dates.
	const yearLink = (next: string) => link({ fy: next, from: '', to: '' });
</script>

<div class="mb-4 flex flex-col gap-3">
	{#if uses.year}
		<YearSwitch {fy} {current} href={yearLink} />
	{/if}

	{#if uses.dates}
		<div class="paired-grid grid gap-2">
			<div class="flex flex-col gap-1">
				<Label for="from">{m.filter_from()}</Label>
				<Input
					name="from"
					autocomplete="off"
					enterkeyhint="next"
					id="from"
					type="date"
					class="min-h-11"
					value={from}
					min={yearStart}
					max={yearEnd}
					onchange={(e: InputChange) =>
						valid(e.currentTarget.value) && choose({ from: e.currentTarget.value })}
				/>
			</div>
			<div class="flex flex-col gap-1">
				<Label for="to">{m.filter_to()}</Label>
				<Input
					name="to"
					autocomplete="off"
					enterkeyhint="done"
					id="to"
					type="date"
					class="min-h-11"
					value={to}
					min={yearStart}
					max={yearEnd}
					onchange={(e: InputChange) =>
						valid(e.currentTarget.value) && choose({ to: e.currentTarget.value })}
				/>
			</div>
		</div>
	{/if}

	{#if uses.people}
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
	{/if}

	<div class="paired-grid grid gap-2">
		{#if uses.people}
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
		{/if}
		{#if uses.package}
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
						<NativeSelect.Option value={p.id}>{named(p)}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			</div>
		{/if}
		{#if uses.method}
			<div class="flex flex-col gap-1">
				<Label for="method">{m.filter_method()}</Label>
				<NativeSelect.Root
					name="method"
					autocomplete="off"
					id="method"
					class="min-h-11 w-full"
					value={method}
					onchange={(e: SelectChange) => choose({ method: e.currentTarget.value })}
				>
					<NativeSelect.Option value="">{m.filter_all()}</NativeSelect.Option>
					<NativeSelect.Option value="cash">{m.method_cash()}</NativeSelect.Option>
					<NativeSelect.Option value={kind === 'payments' ? 'upi' : 'bank'}>
						{kind === 'payments' ? m.method_upi() : m.method_bank()}
					</NativeSelect.Option>
				</NativeSelect.Root>
			</div>
		{/if}
		{#if uses.expenseKind}
			<div class="flex flex-col gap-1">
				<Label for="kind">{m.filter_kind()}</Label>
				<NativeSelect.Root
					name="kind"
					autocomplete="off"
					id="kind"
					class="min-h-11 w-full"
					value={expenseKind}
					onchange={(e: SelectChange) => choose({ kind: e.currentTarget.value })}
				>
					<NativeSelect.Option value="">{m.filter_all()}</NativeSelect.Option>
					{#each options.expenseKinds as k (k.code)}
						<NativeSelect.Option value={k.code}>{named(k)}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			</div>
		{/if}
	</div>

	<ExportButtons
		disabled={!table}
		tables={() => (table ? [table] : [])}
		fileName={`${kind}-${kind === 'dues' ? studioToday() : fy}`}
	/>
</div>
<LoadProblem of={optionsQuery} />

<PageBoundary key={JSON.stringify(filters)}>
	{#snippet skeleton()}<TableSkeleton />{/snippet}
	{@const table = reportTable(await reportQuery, subtitle)}
	{#if table.rows.length}
		<p class="mb-2 text-sm text-muted-foreground">{m.report_rows({ count: table.rows.length })}</p>
		<ReportTable {table}>
			{#snippet cell({ column, row, text }: CellArgs)}
				{#if kind === 'payments' && column.key === 'receipt'}
					<Button
						href="/finance/receipts/{row.id}"
						variant="link"
						class="min-h-12 px-0 text-base underline"
					>
						{text}
					</Button>
				{:else if kind === 'dues' && column.key === 'payer'}
					<Button
						href="/finance/payer/{row.party}"
						variant="link"
						class="min-h-12 px-0 text-base underline"
					>
						{text}
					</Button>
				{:else if kind === 'attendance' && column.key === 'name'}
					<Button href="/members/{row.id}" variant="link" class="min-h-12 px-0 text-base underline">
						{text}
					</Button>
				{:else}
					{text}
				{/if}
			{/snippet}
		</ReportTable>
	{:else}
		<Empty.Root class="border p-4">
			<Empty.Header>
				<Empty.Description class="text-base">{m.report_empty()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/if}
</PageBoundary>
