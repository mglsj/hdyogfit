import type { Table, Column, CellValue } from './table';
import { zip } from './zip';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function clean(value: string) {
	return value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '');
}

function xml(value: string) {
	return clean(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

function sheetName(name: string, used: Set<string>) {
	const base =
		clean(name)
			.replace(/[[\]:*?/\\]/g, ' ')
			.trim()
			.replace(/^'+|'+$/g, '')
			.trim() || 'Sheet';
	for (let n = 1; ; n++) {
		const suffix = n === 1 ? '' : ` (${n})`;
		const prefix = base
			.slice(0, 31 - suffix.length)
			.replace(/[\ud800-\udbff]$/, '')
			.replace(/'+$/, '');
		const candidate = prefix + suffix;
		const key = candidate.toLowerCase();
		if (!used.has(key)) {
			used.add(key);
			return xml(candidate);
		}
	}
}

/** Turn a zero-based column index into A, B, ... AA, AB. */
function letter(index: number) {
	let result = '';
	for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26))
		result = String.fromCharCode(65 + ((i - 1) % 26)) + result;
	return result;
}

function style(font: number, fill = 0, format = 0) {
	return `<xf fontId="${font}" fillId="${fill}" borderId="0" numFmtId="${format}" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>`;
}

// Plain, title, header, bold, money, bold money, date, bold date.
const styles = `<styleSheet xmlns="${main}">
<numFmts count="2"><numFmt numFmtId="164" formatCode="[$₹-4009]#,##,##0.00"/><numFmt numFmtId="165" formatCode="dd-mmm-yyyy"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E5E4"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
${style(0)}${style(1)}${style(2, 2)}${style(2)}
${style(0, 0, 164)}${style(2, 0, 164)}${style(0, 0, 165)}${style(2, 0, 165)}
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function inline(ref: string, value: string, s: number) {
	return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

function cell(ref: string, kind: Column['kind'], value: CellValue | undefined, bold: boolean) {
	if (value == null) return '';
	let s = bold ? 3 : 0;
	if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
		// Studio dates have no time zone. Excel counts 1900 as a leap year.
		const days = Date.parse(value) / 86400000;
		if (Number.isFinite(days)) {
			value = days + (value < '1900-03-01' ? 25568 : 25569);
			s = bold ? 7 : 6;
		}
	}
	if (kind === 'text' || typeof value === 'string' || !Number.isFinite(value))
		return inline(ref, String(value), s);
	if (kind === 'money') {
		value /= 100;
		s = bold ? 5 : 4;
	}
	return `<c r="${ref}" s="${s}"><v>${value}</v></c>`;
}

function worksheet(table: Table) {
	const { columns, subtitle, totals } = table;
	const rows: string[] = [];
	function row(content: string) {
		rows.push(`<row r="${rows.length + 1}">${content}</row>`);
	}
	row(inline('A1', table.title, 1));
	if (subtitle) row(inline('A2', subtitle, 0));
	row('');
	const letters = columns.map((_, i) => letter(i));
	row(columns.map((c, i) => inline(letters[i] + (rows.length + 1), c.label, 2)).join(''));
	const x = table.freeze?.columns ?? 0;
	const y = rows.length + (table.freeze?.rows ?? 0);
	const pane = `<pane xSplit="${x}" ySplit="${y}" topLeftCell="${letter(x)}${y + 1}" activePane="${x ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>`;
	function dataRow(values: Table['rows'][number], bold: boolean) {
		row(
			columns
				.map((c, i) => cell(letters[i] + (rows.length + 1), c.kind, values[c.key], bold))
				.join('')
		);
	}
	for (const values of table.rows) dataRow(values, false);
	if (totals) dataRow(totals, true);
	const widths = columns
		.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 14}" customWidth="1"/>`)
		.join('');
	return `<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><cols>${widths}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

function relationship(id: string, type: string, target: string) {
	return `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"/>`;
}

/** Package the reports as Excel sheets with inline text and typed values. */
export function workbook(tables: Table[]): Uint8Array {
	if (!tables.length) throw new RangeError('A workbook needs at least one sheet');
	const encoder = new TextEncoder();
	const files: { name: string; data: Uint8Array }[] = [];
	function add(name: string, content: string) {
		files.push({ name, data: encoder.encode(content) });
	}
	const used = new Set<string>();
	const sheets: string[] = [];
	const links = [relationship('styles', 'styles', 'styles.xml')];
	const types: string[] = [];
	tables.forEach((table, i) => {
		const n = i + 1;
		const path = `worksheets/sheet${n}.xml`;
		sheets.push(`<sheet name="${sheetName(table.name, used)}" sheetId="${n}" r:id="rId${n}"/>`);
		links.push(relationship('rId' + n, 'worksheet', path));
		types.push(`<Override PartName="/xl/${path}" ContentType="${mime}.worksheet+xml"/>`);
		add('xl/' + path, worksheet(table));
	});
	add(
		'[Content_Types].xml',
		`<Types xmlns="${pkg}/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="xml" ContentType="application/xml"/>
 <Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/>
 <Override PartName="/xl/styles.xml" ContentType="${mime}.styles+xml"/>
 ${types.join('')}</Types>`
	);
	add(
		'_rels/.rels',
		`<Relationships xmlns="${pkg}/relationships">${relationship('rId1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`
	);
	add(
		'xl/workbook.xml',
		`<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${sheets.join('')}</sheets></workbook>`
	);
	add(
		'xl/_rels/workbook.xml.rels',
		`<Relationships xmlns="${pkg}/relationships">${links.join('')}</Relationships>`
	);
	add('xl/styles.xml', styles);
	return zip(files);
}
