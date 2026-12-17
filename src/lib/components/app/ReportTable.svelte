<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import type { Snippet } from 'svelte';
	import type { CellValue, Column, Table } from '#lib/exports/table.ts';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A report on screen: scrolls sideways on a phone and keeps the first column visible on larger screens.
	 * Tap a heading to sort by it; tap again to reverse.
	 */
	let {
		table,
		cell
	}: {
		table: Table;
		/** Draws a cell differently (a link, a coloured status); return nothing to use the default. */
		cell?: Snippet<[{ column: Column; row: Record<string, CellValue>; text: string }]>;
	} = $props();

	let sortKey = $state<string | null>(null);
	let descending = $state(false);

	const rows = $derived.by(() => {
		if (!sortKey) return table.rows;
		const key = sortKey;
		return [...table.rows].sort((a, b) => {
			const x = a[key];
			const y = b[key];
			if (x == null || x === '') return 1;
			if (y == null || y === '') return -1;
			const order =
				typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
			return descending ? -order : order;
		});
	});

	function sortBy(key: string) {
		if (sortKey === key) descending = !descending;
		else {
			sortKey = key;
			descending = false;
		}
	}

	function show(column: Column, value: CellValue | undefined) {
		if (value == null || value === '') return '';
		if (column.kind === 'money' && typeof value === 'number') return formatRupees(value);
		if (column.kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
			return formatDate(value, { weekday: undefined });
		return String(value);
	}

	const right = (column: Column) => column.kind === 'money' || column.kind === 'number';
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide reports.) -->
<div
	role="region"
	aria-label={table.title}
	tabindex="0"
	class="report-table w-full min-w-0 overflow-x-auto rounded-xl border bg-card"
>
	<table class="w-full border-separate border-spacing-0 text-sm">
		<thead>
			<tr>
				{#each table.columns as column, i (column.key)}
					<th
						scope="col"
						class={[
							'border-b bg-muted px-3 py-2 font-medium whitespace-nowrap',
							right(column) ? 'text-right' : 'text-left',
							i === 0 && 'z-10 sm:sticky sm:left-0'
						]}
						aria-sort={sortKey === column.key ? (descending ? 'descending' : 'ascending') : 'none'}
					>
						<button
							type="button"
							class="inline-flex min-h-12 items-center gap-1 underline-offset-4 hover:underline"
							aria-label={m.report_sort({ column: column.label })}
							onclick={() => sortBy(column.key)}
						>
							{column.label}
							{#if sortKey === column.key}
								{#if descending}<ArrowDown aria-hidden="true" class="size-3.5" />{:else}<ArrowUp
										aria-hidden="true"
										class="size-3.5"
									/>{/if}
							{/if}
						</button>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row, r (r)}
				<tr class="even:bg-muted/40">
					{#each table.columns as column, i (column.key)}
						{@const text = show(column, row[column.key])}
						<td
							class={[
								'border-b px-3 py-2 whitespace-nowrap',
								right(column) && 'text-right tabular-nums',
								i === 0 && 'z-10 bg-card font-medium sm:sticky sm:left-0'
							]}
						>
							{#if cell}{@render cell({ column, row, text })}{:else}{text}{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
		{#if table.totals}
			<tfoot>
				<tr class="font-semibold">
					{#each table.columns as column, i (column.key)}
						<td
							class={[
								'bg-muted px-3 py-2 whitespace-nowrap',
								right(column) && 'text-right tabular-nums',
								i === 0 && 'z-10 sm:sticky sm:left-0'
							]}
						>
							{show(column, table.totals[column.key])}
						</td>
					{/each}
				</tr>
			</tfoot>
		{/if}
	</table>
</div>
