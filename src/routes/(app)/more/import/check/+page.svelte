<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import ReportTable from '#lib/components/app/ReportTable.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import type { Column, Table } from '#lib/exports/table.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getCheck, getImport } from '../import.remote';
	import { monthLabel } from '../labels';

	const overview = $derived(await getImport());
	const check = $derived(overview ? await getCheck(overview.run.id) : null);

	const table = $derived<Table | null>(
		check && {
			name: 'Check',
			title: m.import_step_check(),
			freeze: { columns: 1 },
			columns: [
				{ key: 'month', label: m.import_col_month(), kind: 'text' },
				{ key: 'status', label: m.import_col_status(), kind: 'text' },
				{ key: 'cashExcel', label: m.import_col_cash_excel(), kind: 'money' },
				{ key: 'cashApp', label: m.import_col_cash_app(), kind: 'money' },
				{ key: 'upiExcel', label: m.import_col_upi_excel(), kind: 'money' },
				{ key: 'upiApp', label: m.import_col_upi_app(), kind: 'money' },
				{ key: 'expensesExcel', label: m.import_col_expenses_excel(), kind: 'money' },
				{ key: 'expensesApp', label: m.import_col_expenses_app(), kind: 'money' }
			],
			rows: check.months.map((row) => {
				const same =
					row.excel.cash === row.app.cash &&
					row.excel.upi === row.app.upi &&
					row.excel.expenses === row.app.expenses;
				return {
					month: monthLabel(row.month),
					status: same ? m.import_match() : m.import_differs(),
					cashExcel: row.excel.cash,
					cashApp: row.app.cash,
					upiExcel: row.excel.upi,
					upiApp: row.app.upi,
					expensesExcel: row.excel.expenses,
					expensesApp: row.app.expenses
				};
			})
		}
	);
</script>

<PageHeader title={m.import_step_check()} back="/more/import" />

<p class="mb-4 text-muted-foreground">{m.import_check_help()}</p>

{#if check && table}
	<p class="mb-4 font-medium">
		{m.import_check_paid({ excel: check.paidMonths.excel, imported: check.paidMonths.imported })}
	</p>
	<ReportTable {table}>
		{#snippet cell({ column, text }: { column: Column; text: string })}
			{#if column.key === 'status'}
				<Badge variant={text === m.import_match() ? 'secondary' : 'destructive'}>{text}</Badge>
			{:else}
				{text}
			{/if}
		{/snippet}
	</ReportTable>
{/if}
