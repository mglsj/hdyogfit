import { expect, it } from 'vitest';
import type { Table } from './table';
import { workbook } from './xlsx';

/** Read the uncompressed XML parts in local header order. */
function unzip(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer);
	const decoder = new TextDecoder();
	const parts: Record<string, string> = {};
	let at = 0;
	while (view.getUint32(at, true) === 0x04034b50) {
		expect(view.getUint16(at + 8, true)).toBe(0);
		const size = view.getUint32(at + 18, true);
		const nameEnd = at + 30 + view.getUint16(at + 26, true);
		const name = decoder.decode(bytes.subarray(at + 30, nameEnd));
		at = nameEnd + view.getUint16(at + 28, true);
		parts[name] = decoder.decode(bytes.subarray(at, at + size));
		at += size;
	}
	expect(view.getUint32(at, true)).toBe(0x02014b50);
	return parts;
}

const table: Table = {
	name: 'Fees/?',
	title: 'Fees & dues',
	subtitle: 'April',
	columns: [
		{ key: 'who', label: 'Name', kind: 'text', width: 24 },
		{ key: 'paid', label: 'Paid', kind: 'money' },
		{ key: 'day', label: 'Date', kind: 'date' },
		{ key: 'count', label: 'Count', kind: 'number' }
	],
	rows: [{ who: 'सीमा &<>', paid: 150000, day: '2026-04-01', count: 2 }],
	totals: { who: 'Total', paid: 150000 },
	freeze: { columns: 1, rows: 2 }
};

it('writes typed values, styled totals and frozen headings', () => {
	const parts = unzip(workbook([table]));
	const sheet = parts['xl/worksheets/sheet1.xml'];
	expect(sheet).toContain(
		'<pane xSplit="1" ySplit="6" topLeftCell="B7" activePane="bottomRight" state="frozen"/>'
	);
	expect(sheet).toContain('width="24"');
	expect(sheet).toContain('width="14"');
	expect(sheet).toContain('Fees &amp; dues');
	expect(sheet).toContain('April');
	expect(sheet).toContain('<row r="3"></row><row r="4"><c r="A4" s="2"');
	expect(sheet).toContain('सीमा &amp;&lt;&gt;');
	expect(sheet).toContain('<c r="B5" s="4"><v>1500</v>');
	expect(sheet).toContain('<c r="C5" s="6"><v>46113</v>');
	expect(sheet).toContain('<c r="D5" s="0"><v>2</v>');
	expect(sheet).toContain('<row r="6"><c r="A6" s="3"');
	expect(sheet).toContain('Total</t></is></c><c r="B6" s="5"><v>1500</v>');
	expect(parts['xl/styles.xml']).toContain('[$₹-4009]#,##,##0.00');
	expect(parts['xl/styles.xml']).toContain('dd-mmm-yyyy');
});

it('links uniquely named sheets and freezes through row three without a subtitle', () => {
	const long = 'a'.repeat(31);
	const parts = unzip(
		workbook(
			['Fees/?', 'fees[]:*\\', long + '1', long + '2', '/'].map((name) => ({
				...table,
				name,
				subtitle: undefined,
				freeze: undefined
			}))
		)
	);
	const book = parts['xl/workbook.xml'];
	for (const name of ['Fees', 'fees (2)', long, 'a'.repeat(27) + ' (2)', 'Sheet'])
		expect(book).toContain(`name="${name}"`);
	expect(parts['_rels/.rels']).toContain('xl/workbook.xml');
	expect(parts['[Content_Types].xml']).toContain('/xl/worksheets/sheet5.xml');
	expect(parts['xl/_rels/workbook.xml.rels']).toContain('Target="worksheets/sheet5.xml"');
	expect(parts['xl/worksheets/sheet5.xml']).toContain('ySplit="3" topLeftCell="A4"');
});
