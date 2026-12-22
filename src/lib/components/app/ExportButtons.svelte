<script lang="ts">
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import FileText from '@lucide/svelte/icons/file-text';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { saveFile } from '#lib/exports/download.ts';
	import type { Table } from '#lib/exports/table.ts';
	import { formatDate } from '#lib/format.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Downloads the report as Excel or PDF, made on the device. */
	let {
		tables,
		pdf: printable,
		fileName,
		disabled = false
	}: {
		tables: () => Table[];
		/** What the PDF prints, when a page needs a narrower layout than the Excel sheets. */
		pdf?: () => Table;
		fileName: string;
		/** While the report is still loading. */
		disabled?: boolean;
	} = $props();

	let busy = $state<'xlsx' | 'pdf' | null>(null);

	async function excel() {
		busy = 'xlsx';
		try {
			const { workbook } = await import('#lib/exports/xlsx.ts');
			saveFile(
				workbook(tables()),
				`${fileName}.xlsx`,
				'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
			);
		} finally {
			busy = null;
		}
	}

	async function pdf() {
		busy = 'pdf';
		try {
			await document.fonts.ready;
			const { tablePdf } = await import('#lib/exports/table-pdf.ts');
			// A PDF holds one table; extra sheets (like totals) are for Excel.
			const bytes = await tablePdf(printable?.() ?? tables()[0], {
				makeCanvas: () => document.createElement('canvas'),
				pageLabel: (page, total) => m.doc_page({ page, total }),
				generated: m.report_generated({ date: formatDate(studioToday()) })
			});
			saveFile(bytes, `${fileName}.pdf`, 'application/pdf');
		} finally {
			busy = null;
		}
	}
</script>

<p class="sr-only" role="status">{busy ? m.loading() : ''}</p>

<div class="paired-grid grid gap-2">
	<Button size="lg" variant="outline" disabled={disabled || busy !== null} onclick={excel}>
		{#if busy === 'xlsx'}<Spinner
				aria-hidden="true"
				data-icon="inline-start"
			/>{:else}<FileSpreadsheet aria-hidden="true" data-icon="inline-start" />{/if}
		{m.export_excel()}
	</Button>
	<Button size="lg" variant="outline" disabled={disabled || busy !== null} onclick={pdf}>
		{#if busy === 'pdf'}<Spinner aria-hidden="true" data-icon="inline-start" />{:else}<FileText
				aria-hidden="true"
				data-icon="inline-start"
			/>{/if}
		{m.export_pdf()}
	</Button>
</div>
