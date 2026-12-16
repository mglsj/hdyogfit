import { describe, expect, it } from 'vitest';
import { workbook } from '#lib/exports/xlsx.ts';
import { fingerprint, readWorkbook, type Workbook } from './xlsx-read';
import { syntheticLedger, toXlsx } from './testing';

const encode = (s: string) => new TextEncoder().encode(s);

async function deflate(data: Uint8Array) {
	const stream = new Blob([data as BlobPart])
		.stream()
		.pipeThrough(new CompressionStream('deflate-raw'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A small deflated ZIP, as Excel saves workbooks (checksums are not read, so left zero). */
async function deflatedZip(files: Record<string, string>) {
	const parts: Uint8Array[] = [];
	const directory: Uint8Array[] = [];
	let offset = 0;
	for (const [name, text] of Object.entries(files)) {
		const raw = encode(text);
		const data = await deflate(raw);
		const nameBytes = encode(name);
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(8, 8, true);
		local.setUint32(18, data.length, true);
		local.setUint32(22, raw.length, true);
		local.setUint16(26, nameBytes.length, true);
		parts.push(new Uint8Array(local.buffer), nameBytes, data);
		const central = new DataView(new ArrayBuffer(46));
		central.setUint32(0, 0x02014b50, true);
		central.setUint16(10, 8, true);
		central.setUint32(20, data.length, true);
		central.setUint32(24, raw.length, true);
		central.setUint16(28, nameBytes.length, true);
		central.setUint32(42, offset, true);
		directory.push(new Uint8Array(central.buffer), nameBytes);
		offset += 30 + nameBytes.length + data.length;
	}
	const size = directory.reduce((s, p) => s + p.length, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, Object.keys(files).length, true);
	end.setUint16(10, Object.keys(files).length, true);
	end.setUint32(12, size, true);
	end.setUint32(16, offset, true);
	const all = [...parts, ...directory, new Uint8Array(end.buffer)];
	const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
	let at = 0;
	for (const p of all) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

describe('readWorkbook', () => {
	it('reads a workbook saved the way Excel saves it', async () => {
		const bytes = await deflatedZip({
			'xl/workbook.xml':
				'<workbook><sheets><sheet name="Receipts &amp; more" sheetId="1" r:id="rId1"/></sheets></workbook>',
			'xl/_rels/workbook.xml.rels':
				'<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
			'xl/sharedStrings.xml':
				'<sst><si><t>Member Name</t></si><si><r><t>Asha </t></r><r><t>Verma</t></r></si><si><t xml:space="preserve">  </t></si></sst>',
			'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
				<row r="8"><c r="B8" t="s"><v>0</v></c><c r="C8" t="s"><v>2</v></c></row>
				<row r="9"><c r="B9" t="s"><v>1</v></c><c r="C9"><f>A1</f><v>46113</v></c><c r="D9" t="b"><v>1</v></c><c r="E9" t="str"><v>UPI</v></c></row>
				<row r="10"/>
			</sheetData></worksheet>`
		});
		expect(await readWorkbook(bytes)).toEqual({
			sheets: [
				{
					name: 'Receipts & more',
					rows: [
						{ n: 8, cells: { B: 'Member Name' } },
						{ n: 9, cells: { B: 'Asha Verma', C: 46113, D: true, E: 'UPI' } }
					]
				}
			]
		});
	});

	it('reads back the workbooks the app exports', async () => {
		const bytes = workbook([
			{
				name: 'Fees',
				title: 'Fees',
				columns: [
					{ key: 'name', label: 'Name', kind: 'text' },
					{ key: 'paid', label: 'Paid', kind: 'money' }
				],
				rows: [{ name: 'Ravi <Kumar>', paid: 150000 }]
			}
		]);
		const read = await readWorkbook(bytes);
		expect(read.sheets[0].name).toBe('Fees');
		const cells = read.sheets[0].rows.flatMap((r) => Object.values(r.cells));
		expect(cells).toContain('Ravi <Kumar>');
		expect(cells).toContain(1500);
	});

	it('refuses a file that is not a workbook', async () => {
		await expect(readWorkbook(encode('hello'))).rejects.toThrow('not_a_workbook');
	});

	it('fingerprints the exact bytes', async () => {
		expect(await fingerprint(encode('abc'))).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
	});
});

describe('the test workbook writer', () => {
	it('writes the synthetic ledger so the reader gets every cell back', async () => {
		const book = syntheticLedger();
		const back = await readWorkbook(toXlsx(book));
		const normal = (b: Workbook) =>
			b.sheets.map((s) => ({
				name: s.name,
				// Empty cells are not cells: the reader skips them, as Excel does.
				rows: s.rows
					.map((r) => ({
						n: r.n,
						cells: Object.fromEntries(Object.entries(r.cells).filter(([, v]) => v !== ''))
					}))
					.filter((r) => Object.keys(r.cells).length)
			}));
		expect(normal(back)).toEqual(normal(book));
	});
});
