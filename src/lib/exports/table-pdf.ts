import { imagePdf } from '../documents/pdf';
import { rupees, type CellValue, type Column, type Table } from './table';
import { pageLayout, columnWidths, fitText, margin, rowHeight } from './table-layout';

const font = '"Inter Variable", "Noto Sans Devanagari", "Nirmala UI", system-ui, sans-serif';
const ink = '#1c1917';
const muted = '#57534e';
const dateFormat = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

function display(value: CellValue | undefined, kind: Column['kind']) {
	if (value == null) return '';
	if (kind === 'money' && typeof value === 'number') return rupees(value);
	if (kind === 'date' && typeof value === 'string') {
		const date = Date.parse(value);
		if (Number.isFinite(date)) return dateFormat.format(date);
	}
	return String(value);
}

type Options = {
	makeCanvas: () => HTMLCanvasElement;
	pageLabel?: (n: number, total: number) => string;
	generated?: string;
};

/** Draw and encode one page at a time so long reports don't keep every canvas in memory. */
export async function tablePdf(table: Table, options: Options): Promise<Uint8Array> {
	const { columns, rows, totals } = table;
	const { width, height, pages } = pageLayout(rows.length + (totals ? 1 : 0), table.landscape);
	const available = width - 2 * margin;
	const widths = columnWidths(columns, available);
	const images = [];
	for (const [index, page] of pages.entries()) {
		const canvas = options.makeCanvas();
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas unavailable');
		const measure = (text: string) => ctx.measureText(text).width;
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, width, height);
		ctx.textBaseline = 'middle';
		ctx.fillStyle = ink;
		ctx.font = `700 ${index === 0 ? 40 : 28}px ${font}`;
		ctx.fillText(fitText(table.title, available, measure), margin, 68);
		if (index === 0 && table.subtitle) {
			ctx.fillStyle = muted;
			ctx.font = `400 24px ${font}`;
			ctx.fillText(fitText(table.subtitle, available, measure), margin, 120);
		}

		let y = page.headerTop;
		const drawRow = (data?: Table['rows'][number], stripe = false, bold = false) => {
			if (!data || stripe || bold) {
				ctx.fillStyle = !data || bold ? '#e7e5e4' : '#f5f5f4';
				ctx.fillRect(margin, y, available, rowHeight);
			}
			ctx.fillStyle = ink;
			ctx.font = `${!data || bold ? 700 : 400} 22px ${font}`;
			let x = margin;
			columns.forEach(({ kind, key, label }, i) => {
				const right = kind === 'money' || kind === 'number';
				ctx.textAlign = right ? 'right' : 'left';
				const text = data ? display(data[key], kind) : label;
				ctx.fillText(
					fitText(text, widths[i] - 20, measure),
					right ? x + widths[i] - 10 : x + 10,
					y + rowHeight / 2
				);
				x += widths[i];
			});
			y += rowHeight;
		};
		drawRow();
		for (let i = page.start; i < page.end; i++) {
			if (i === rows.length) drawRow(totals, false, true);
			else drawRow(rows[i], i % 2 === 1);
		}

		const label =
			options.pageLabel?.(index + 1, pages.length) ?? `Page ${index + 1} of ${pages.length}`;
		ctx.font = `400 20px ${font}`;
		ctx.fillStyle = muted;
		ctx.textAlign = 'right';
		ctx.fillText(fitText(label, available, measure), width - margin, height - 54);
		if (options.generated) {
			ctx.textAlign = 'left';
			ctx.fillText(
				fitText(options.generated, available - measure(label) - 20, measure),
				margin,
				height - 54
			);
		}
		const blob = await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(
				(b) => (b ? resolve(b) : reject(new Error('Could not encode page'))),
				'image/jpeg',
				0.9
			)
		);
		images.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width, height });
	}
	return imagePdf(images, table.title);
}
