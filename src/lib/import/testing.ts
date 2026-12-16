/** A synthetic workbook laid out like the studio's ledger, for tests only. Made-up people. */
import { zip } from '../exports/zip';
import type { CellValue, Sheet, Workbook } from './xlsx-read';

// Excel day numbers for the synthetic workbook.
const day = (iso: string) => (Date.parse(iso) - Date.UTC(1899, 11, 30)) / 86400000;

const sheet = (name: string, rows: Record<number, Record<string, CellValue>>): Sheet => ({
	name,
	rows: Object.entries(rows).map(([n, cells]) => ({ n: +n, cells }))
});

/** The same layout as the studio's workbook, with made-up people. */
export function syntheticLedger(): Workbook {
	return {
		sheets: [
			sheet('Fee_JNR', {
				1: { A: 'Membership/Package Fee Status' },
				2: { C: day('2026-04-01'), E: day('2026-05-01'), G: day('2026-06-01') },
				3: {
					A: 'S No',
					B: 'NAME',
					C: 'Date of Joining',
					D: 'Fee \r\nStatus',
					E: 'Date of Joining',
					F: 'Fee \r\nStatus',
					G: 'Date of Joining',
					H: 'Fee \r\nStatus'
				},
				4: {
					A: 1,
					B: 'TARA  SINGH',
					C: day('2026-04-10'),
					D: 'Paid',
					E: day('2026-05-10'),
					F: 'Paid',
					G: 'N/a',
					H: 'Break'
				},
				5: { A: 2, B: 'VEER SINGH', C: 'N/a', D: 'N/a', E: day('2026-05-03'), F: 'Paid' }
			}),
			sheet('Fee_SNR', {
				2: { C: day('2026-04-01') },
				3: { A: 'S No', B: 'NAME', C: 'Date of Joining', D: 'Fee \r\nStatus' },
				4: { A: 1, B: 'Kavya Rao', C: day('2026-04-05'), D: 'LEFT' }
			}),
			sheet('Receipts', {
				1: { B: 'SUMMARY', F: 'HEERADHAN YOGFIT' },
				3: { B: 'CASH', C: 2000 },
				8: {
					B: 'S No',
					C: 'Date of Payment',
					D: 'Fee Month',
					E: 'Session',
					F: 'Member Name',
					G: 'Amount',
					H: 'Receipt Method',
					I: 'Date of Joining'
				},
				9: {
					B: 1,
					C: day('2026-04-10'),
					D: day('2026-04-01'),
					E: 'Evening',
					F: 'Tara Singh',
					G: 1000,
					H: 'CASH'
				},
				10: {
					B: 2,
					C: day('2026-05-11'),
					D: 'May',
					E: 'Evening',
					F: 'TARA SINGH',
					G: 1000,
					H: 'UPI'
				},
				11: { B: 3, C: day('2026-05-11'), D: 'May', F: 'Tara Singh', G: 500, H: 'UPI' },
				12: { B: 4, C: '', F: 'Kavya Rao', G: 1200, H: 'UPI' },
				13: { B: 5, C: day('2026-05-04'), F: 'Veer Singh', G: 0, H: 'UPI' },
				14: { B: 6, C: day('2026-05-04'), F: 'Veer Singh', G: 900, H: 'Cheque' }
			}),
			sheet('Payments', {
				10: {
					B: 'S.No',
					C: 'Date',
					D: 'Particulars',
					E: 'Payment Month',
					F: 'Payment Method',
					G: 'Amount'
				},
				11: { B: 1, C: day('2026-04-30'), D: 'Hall rent', E: 'April', F: 'UPI', G: 5000 }
			}),
			sheet('Ledger', {
				2: { A: 'Month', B: 'CASH', C: 'UPI', D: 'CR', E: 'DR', F: 'Expense', G: 'Balance' },
				3: { A: day('2026-04-01'), B: 1000, C: 0, F: 5000 },
				4: { A: day('2026-05-01'), B: 0, C: 1500, F: 0 }
			}),
			sheet('Mem_Juniors', {
				1: { A: 'HEERADHAN YOGFIT\r\nMember List' },
				2: {
					A: "Student's Name",
					B: 'Date of Joining',
					C: "Father's Name",
					D: 'Contact No',
					E: "Mother's Name",
					F: 'Contact No2',
					G: 'Address',
					H: 'Email Address',
					K: 'Date of\r\nBirth'
				},
				3: {
					A: 'TARA SINGH',
					B: day('2026-04-10'),
					C: 'ARJUN SINGH',
					D: 9811111111,
					E: 'MEENA SINGH',
					F: 9822222222,
					G: 'Lane 1',
					H: 'Singh@Example.test',
					K: '05/08/2015'
				},
				4: { A: 'VEER SINGH', B: day('2026-05-03'), C: 'ARJUN SINGH', D: 9811111111 },
				5: { A: 'NO PHONE KID', B: day('2026-05-03'), C: 'SOMEONE' }
			}),
			sheet('Member List', {
				2: {
					A: 'Member Name',
					B: 'Date of Joining',
					C: "Father's\r\nHusband's Name",
					D: 'Contact No',
					E: 'Imergancy\r\nContact No',
					F: 'Address',
					G: 'Email Address',
					I: 'Date of\r\nBirth'
				},
				3: { A: 'KAVYA RAO', B: day('2026-04-05'), D: '+91 98333 33333', E: 9844444444 },
				4: { A: 'Twin Name', B: day('2026-04-05'), D: 9855555555 },
				5: { A: 'TWIN  NAME', B: day('2026-04-06'), D: 9866666666 }
			})
		]
	};
}

const escapeXml = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Writes a workbook as a real .xlsx file, cell for cell, for upload tests. */
export function toXlsx(book: Workbook): Uint8Array {
	const encoder = new TextEncoder();
	const file = (name: string, text: string) => ({ name, data: encoder.encode(text) });
	const sheets = book.sheets.map((sheet, i) => {
		const rows = sheet.rows
			.map((row) => {
				const cells = Object.entries(row.cells)
					.map(([col, value]) => {
						const ref = `${col}${row.n}`;
						if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
						if (typeof value === 'boolean')
							return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
						return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
					})
					.join('');
				return `<row r="${row.n}">${cells}</row>`;
			})
			.join('');
		return file(
			`xl/worksheets/sheet${i + 1}.xml`,
			`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`
		);
	});
	const ns = 'http://schemas.openxmlformats.org';
	return zip([
		file(
			'[Content_Types].xml',
			`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${book.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`
		),
		file(
			'_rels/.rels',
			`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
		),
		file(
			'xl/workbook.xml',
			`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${book.sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
		),
		file(
			'xl/_rels/workbook.xml.rels',
			`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${ns}/package/2006/relationships">${book.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`
		),
		...sheets
	]);
}
