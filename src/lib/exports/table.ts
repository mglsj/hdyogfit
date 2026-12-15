/**
 * A report table, already translated and filtered, ready to export. The same model feeds
 * the XLSX writer and the PDF renderer, so a register looks the same in both.
 */
export type CellValue = string | number | null;

export type Column = {
	key: string;
	label: string;
	/** money: integer paise, shown as rupees; date: a YYYY-MM-DD studio date. */
	kind: 'text' | 'money' | 'date' | 'number';
	/** Width in characters (XLSX) and relative width (PDF). */
	width?: number;
	/** Print this text column in full (an identifier like a receipt number), never shortened. */
	keep?: boolean;
};

export type Table = {
	/** Sheet name in a workbook (at most 31 characters, no []:*?/\). */
	name: string;
	title: string;
	subtitle?: string;
	columns: Column[];
	rows: Record<string, CellValue>[];
	/** A bold last row, such as totals. */
	totals?: Record<string, CellValue>;
	/** Rows and columns that stay in view while scrolling (frozen panes in Excel). */
	freeze?: { rows?: number; columns?: number };
	/** Wide tables (like the annual fee matrix) print on landscape pages. */
	landscape?: boolean;
};

/** Formats paise as Indian rupees for PDF cells: 150000 → "₹1,500". */
export function rupees(paise: number) {
	const sign = paise < 0 ? '-' : '';
	const abs = Math.abs(paise);
	const text = new Intl.NumberFormat('en-IN', {
		minimumFractionDigits: abs % 100 === 0 ? 0 : 2,
		maximumFractionDigits: 2
	}).format(abs / 100);
	return `${sign}₹${text}`;
}
