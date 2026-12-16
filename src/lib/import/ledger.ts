/**
 * Turns the studio's Excel ledger (Yoga Ledger 2026-27.xlsx, see docs/MIGRATION.md) into plain
 * records: members, month-by-month fee flags, receipts, expenses and the monthly totals to check
 * against. Nothing here guesses: rows that can't be read are reported as problems, never filled in.
 */
import type { StudioDate } from '#lib/domain/calendar.ts';
import { normalizePhone } from '#lib/domain/members.ts';
import type { CellValue, Sheet, SheetRow, Workbook } from './xlsx-read';

export type Ref = { sheet: string; row: number };
export type Category = 'junior' | 'senior';
export type FeeStatus = 'paid' | 'break' | 'left' | 'none' | 'unknown';

export type LedgerGuardian = { name: string; phone: string; relation: 'father' | 'mother' };

export type LedgerMember = {
	key: string;
	ref: Ref;
	category: Category;
	fullName: string;
	nameKey: string;
	phone: string | null;
	joiningDate: StudioDate | null;
	email: string | null;
	dateOfBirth: StudioDate | null;
	address: string | null;
	emergencyPhone: string | null;
	guardians: LedgerGuardian[];
	/** Juniors sharing a parent's number are siblings in one family. */
	familyKey: string | null;
	familyName: string | null;
};

export type FeeMonth = {
	ref: Ref;
	category: Category;
	name: string;
	nameKey: string;
	/** YYYY-MM of the column. */
	month: string;
	/** The day that month's fee period starts, when written. */
	date: StudioDate | null;
	status: FeeStatus;
};

export type LedgerReceipt = {
	key: string;
	ref: Ref;
	paidOn: StudioDate;
	feeMonth: string | null;
	session: string | null;
	name: string;
	nameKey: string;
	amountPaise: number;
	method: 'cash' | 'upi';
};

export type LedgerExpense = {
	key: string;
	ref: Ref;
	spentOn: StudioDate;
	particulars: string;
	month: string | null;
	method: 'cash' | 'bank';
	amountPaise: number;
};

/** The Ledger sheet's monthly totals, which the import must match. */
export type LedgerMonth = {
	ref: Ref;
	month: string;
	cashPaise: number;
	upiPaise: number;
	expensePaise: number;
};

export type ProblemCode =
	| 'missing_sheet'
	| 'missing_date'
	| 'bad_amount'
	| 'unknown_method'
	| 'missing_phone'
	| 'missing_guardian'
	| 'duplicate_name';

export type Problem = { ref: Ref; code: ProblemCode; detail?: string };

export type LedgerData = {
	members: LedgerMember[];
	feeMonths: FeeMonth[];
	receipts: LedgerReceipt[];
	expenses: LedgerExpense[];
	months: LedgerMonth[];
	problems: Problem[];
};

// ---- Cell helpers ---------------------------------------------------------------------------

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "2026-04-01" from an Excel day number (46113) or text such as 1/4/2026 or 01-04-26. */
export function toDate(value: CellValue | undefined): StudioDate | null {
	if (typeof value === 'number' && value > 20000 && value < 80000) {
		return new Date(EXCEL_EPOCH + Math.round(value) * 86400000).toISOString().slice(0, 10);
	}
	if (typeof value !== 'string') return null;
	const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(value);
	if (!m) return null;
	const [d, mo] = [+m[1], +m[2]];
	const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
	const date = new Date(Date.UTC(y, mo - 1, d));
	if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
	return date.toISOString().slice(0, 10);
}

/**
 * The fee month as YYYY-MM: a date cell, or a month name ("June", "Jun-26"). A name without a
 * year takes the year that puts it nearest the payment date.
 */
export function toMonth(value: CellValue | undefined, near?: StudioDate | null): string | null {
	const date = toDate(value);
	if (date) return date.slice(0, 7);
	if (typeof value !== 'string') return null;
	const m = /^\s*([a-z]{3})[a-z]*\.?[\s'-]*(\d{2}|\d{4})?\s*$/i.exec(value);
	const index = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
	if (index < 0) return null;
	const mm = String(index + 1).padStart(2, '0');
	if (m![2]) return `${m![2].length === 2 ? '20' + m![2] : m![2]}-${mm}`;
	if (!near) return null;
	const year = +near.slice(0, 4);
	const options = [year - 1, year, year + 1].map((y) => `${y}-${mm}`);
	const distance = (ym: string) =>
		Math.abs((+ym.slice(0, 4) - year) * 12 + +ym.slice(5) - +near.slice(5, 7));
	return options.sort((a, b) => distance(a) - distance(b))[0];
}

const text = (value: CellValue | undefined) =>
	value === undefined || typeof value === 'boolean' ? null : String(value).trim() || null;

/** Rupees in a cell to whole paise. */
function toPaise(value: CellValue | undefined): number | null {
	const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[₹,\s]/g, ''));
	return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** How names are compared: case, dots and extra spaces don't matter. Spelling does. */
export const nameKey = (name: string) =>
	name.toUpperCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();

/** "Asha Verma" from "ASHA  VERMA". */
const tidyName = (name: string) =>
	name
		.trim()
		.replace(/\s+/g, ' ')
		.toLowerCase()
		.replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

const phoneOf = (value: CellValue | undefined) => {
	const t = text(value);
	return t ? normalizePhone(t) : null;
};

const label = (value: CellValue | undefined) =>
	typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().toLowerCase() : '';

/** The first row that has every one of these headings, and the column of each heading. */
function findHeader(sheet: Sheet, headings: Record<string, RegExp>) {
	for (const row of sheet.rows) {
		const columns: Record<string, string> = {};
		for (const [field, pattern] of Object.entries(headings)) {
			const column = Object.entries(row.cells).find(([, v]) => pattern.test(label(v)))?.[0];
			if (column) columns[field] = column;
		}
		if (Object.keys(columns).length === Object.keys(headings).length) return { row, columns };
	}
	return null;
}

const rowsAfter = (sheet: Sheet, header: SheetRow) => sheet.rows.filter((r) => r.n > header.n);

// ---- Sheets ---------------------------------------------------------------------------------

function readMembers(
	sheet: Sheet | undefined,
	category: Category,
	problems: Problem[]
): LedgerMember[] {
	if (!sheet) {
		problems.push({
			ref: { sheet: category === 'junior' ? 'Mem_Juniors' : 'Member List', row: 0 },
			code: 'missing_sheet'
		});
		return [];
	}
	const header = findHeader(
		sheet,
		category === 'junior'
			? {
					name: /^student'?s name$/,
					joined: /^date of joining$/,
					father: /^father'?s name$/,
					phone: /^contact no$/,
					mother: /^mother'?s name$/,
					phone2: /^contact no ?2$/,
					address: /^address$/,
					email: /^email/,
					birth: /^date of birth$/
				}
			: {
					name: /^member name$/,
					joined: /^date of joining$/,
					phone: /^contact no$/,
					emergency: /contact no$/,
					address: /^address$/,
					email: /^email/,
					birth: /^date of birth$/
				}
	);
	if (!header) {
		problems.push({ ref: { sheet: sheet.name, row: 0 }, code: 'missing_sheet' });
		return [];
	}
	const c = header.columns;
	// "Imergancy Contact No" also ends in "contact no": take the other column.
	if (c.emergency === c.phone) {
		c.emergency =
			Object.entries(header.row.cells).find(
				([col, v]) => col !== c.phone && /contact no$/.test(label(v))
			)?.[0] ?? '';
	}
	const members: LedgerMember[] = [];
	for (const row of rowsAfter(sheet, header.row)) {
		const name = text(row.cells[c.name]);
		if (!name) continue;
		const ref = { sheet: sheet.name, row: row.n };
		const fullName = tidyName(name);
		const guardians: LedgerGuardian[] = [];
		let phone: string | null;
		if (category === 'junior') {
			const father = text(row.cells[c.father]);
			const mother = text(row.cells[c.mother]);
			const fatherPhone = phoneOf(row.cells[c.phone]);
			const motherPhone = phoneOf(row.cells[c.phone2]);
			if (father && fatherPhone)
				guardians.push({ name: tidyName(father), phone: fatherPhone, relation: 'father' });
			if (mother && motherPhone)
				guardians.push({ name: tidyName(mother), phone: motherPhone, relation: 'mother' });
			phone = fatherPhone ?? motherPhone;
			if (!guardians.length) problems.push({ ref, code: 'missing_guardian' });
		} else {
			phone = phoneOf(row.cells[c.phone]);
		}
		if (!phone) problems.push({ ref, code: 'missing_phone' });
		const surname = fullName.split(' ').at(-1) ?? fullName;
		members.push({
			key: `member:${category}:${nameKey(name)}`,
			ref,
			category,
			fullName,
			nameKey: nameKey(name),
			phone,
			joiningDate: toDate(row.cells[c.joined]),
			email: text(row.cells[c.email])?.toLowerCase() ?? null,
			dateOfBirth: toDate(row.cells[c.birth]),
			address: text(row.cells[c.address]),
			emergencyPhone: c.emergency ? phoneOf(row.cells[c.emergency]) : null,
			guardians,
			familyKey: category === 'junior' && phone ? `family:${phone}` : null,
			familyName: category === 'junior' ? surname : null
		});
	}
	return members;
}

function readFees(sheet: Sheet | undefined, category: Category, problems: Problem[]): FeeMonth[] {
	const name = category === 'junior' ? 'Fee_JNR' : 'Fee_SNR';
	const header = sheet && findHeader(sheet, { name: /^name$/ });
	if (!sheet || !header) {
		problems.push({ ref: { sheet: name, row: 0 }, code: 'missing_sheet' });
		return [];
	}
	// Each month is a "Date of Joining" + "Fee Status" pair; the row above names the month.
	const above = sheet.rows.filter((r) => r.n < header.row.n).at(-1);
	const pairs = Object.entries(header.row.cells)
		.filter(([, v]) => /^date of joining$/.test(label(v)))
		.map(([dateCol]) => {
			const statusCol = Object.keys(header.row.cells).find(
				(col) =>
					col.length === dateCol.length &&
					col > dateCol &&
					/fee status/.test(label(header.row.cells[col]))
			);
			return { dateCol, statusCol, month: toMonth(above?.cells[dateCol]) };
		})
		.filter((p): p is { dateCol: string; statusCol: string; month: string } =>
			Boolean(p.statusCol && p.month)
		);
	const months: FeeMonth[] = [];
	for (const row of rowsAfter(sheet, header.row)) {
		const person = text(row.cells[header.columns.name]);
		if (!person) continue;
		for (const p of pairs) {
			const flag = label(row.cells[p.statusCol]);
			const status: FeeStatus =
				flag === 'paid'
					? 'paid'
					: flag === 'break'
						? 'break'
						: flag === 'left'
							? 'left'
							: flag === 'n/a' || flag === 'na'
								? 'none'
								: 'unknown';
			months.push({
				ref: { sheet: sheet.name, row: row.n },
				category,
				name: person,
				nameKey: nameKey(person),
				month: p.month,
				date: toDate(row.cells[p.dateCol]),
				status
			});
		}
	}
	return months;
}

/** Keys that stay the same when the workbook is uploaded again; the count tells identical rows apart. */
function occurrenceKeys<T>(items: T[], base: (item: T) => string) {
	const seen = new Map<string, number>();
	return items.map((item) => {
		const b = base(item);
		const n = (seen.get(b) ?? 0) + 1;
		seen.set(b, n);
		return `${b}#${n}`;
	});
}

function readReceipts(sheet: Sheet | undefined, problems: Problem[]): LedgerReceipt[] {
	const header =
		sheet &&
		findHeader(sheet, {
			paidOn: /^date of payment$/,
			month: /^fee month$/,
			session: /^session$/,
			name: /^member name$/,
			amount: /^amount$/,
			method: /^receipt method$/
		});
	if (!sheet || !header) {
		problems.push({ ref: { sheet: 'Receipts', row: 0 }, code: 'missing_sheet' });
		return [];
	}
	const c = header.columns;
	const found: Omit<LedgerReceipt, 'key'>[] = [];
	for (const row of rowsAfter(sheet, header.row)) {
		const name = text(row.cells[c.name]);
		if (!name) continue;
		const ref = { sheet: sheet.name, row: row.n };
		const paidOn = toDate(row.cells[c.paidOn]);
		const amountPaise = toPaise(row.cells[c.amount]);
		const method = label(row.cells[c.method]);
		if (!paidOn) problems.push({ ref, code: 'missing_date' });
		if (!amountPaise) problems.push({ ref, code: 'bad_amount' });
		if (method !== 'cash' && method !== 'upi') problems.push({ ref, code: 'unknown_method' });
		if (!paidOn || !amountPaise || (method !== 'cash' && method !== 'upi')) continue;
		found.push({
			ref,
			paidOn,
			feeMonth: toMonth(row.cells[c.month], paidOn),
			session: text(row.cells[c.session]),
			name,
			nameKey: nameKey(name),
			amountPaise,
			method
		});
	}
	// Amount and method are part of the key, so two same-day receipts for one person only share a
	// key when they are identical: correcting or adding a row never swaps them.
	const keys = occurrenceKeys(
		found,
		(r) => `receipt:${r.paidOn}:${r.nameKey}:${r.amountPaise}:${r.method}`
	);
	return found.map((r, i) => ({ ...r, key: keys[i] }));
}

function readExpenses(sheet: Sheet | undefined, problems: Problem[]): LedgerExpense[] {
	const header =
		sheet &&
		findHeader(sheet, {
			date: /^date$/,
			particulars: /^particulars$/,
			month: /^payment month$/,
			method: /^payment method$/,
			amount: /^amount$/
		});
	if (!sheet || !header) {
		problems.push({ ref: { sheet: 'Payments', row: 0 }, code: 'missing_sheet' });
		return [];
	}
	const c = header.columns;
	const found: Omit<LedgerExpense, 'key'>[] = [];
	for (const row of rowsAfter(sheet, header.row)) {
		const particulars = text(row.cells[c.particulars]);
		if (!particulars) continue;
		const ref = { sheet: sheet.name, row: row.n };
		const spentOn = toDate(row.cells[c.date]);
		const amountPaise = toPaise(row.cells[c.amount]);
		const method = label(row.cells[c.method]);
		if (!spentOn) problems.push({ ref, code: 'missing_date' });
		if (!amountPaise) problems.push({ ref, code: 'bad_amount' });
		if (method !== 'cash' && method !== 'upi') problems.push({ ref, code: 'unknown_method' });
		if (!spentOn || !amountPaise || (method !== 'cash' && method !== 'upi')) continue;
		found.push({
			ref,
			spentOn,
			particulars,
			month: toMonth(row.cells[c.month], spentOn),
			method: method === 'cash' ? 'cash' : 'bank',
			amountPaise
		});
	}
	const keys = occurrenceKeys(
		found,
		(e) => `expense:${e.spentOn}:${nameKey(e.particulars)}:${e.amountPaise}:${e.method}`
	);
	return found.map((e, i) => ({ ...e, key: keys[i] }));
}

function readTotals(sheet: Sheet | undefined, problems: Problem[]): LedgerMonth[] {
	const header =
		sheet &&
		findHeader(sheet, { month: /^month$/, cash: /^cash$/, upi: /^upi$/, expense: /^expense$/ });
	if (!sheet || !header) {
		problems.push({ ref: { sheet: 'Ledger', row: 0 }, code: 'missing_sheet' });
		return [];
	}
	const c = header.columns;
	return rowsAfter(sheet, header.row).flatMap((row) => {
		const month = toMonth(row.cells[c.month]);
		if (!month) return [];
		const paise = (v: CellValue | undefined) => (typeof v === 'number' ? Math.round(v * 100) : 0);
		return [
			{
				ref: { sheet: sheet.name, row: row.n },
				month,
				cashPaise: paise(row.cells[c.cash]),
				upiPaise: paise(row.cells[c.upi]),
				expensePaise: paise(row.cells[c.expense])
			}
		];
	});
}

/** Reads the whole workbook. The same file always gives the same records and keys. */
export function readLedger(workbook: Workbook): LedgerData {
	const problems: Problem[] = [];
	const sheet = (name: string) =>
		workbook.sheets.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
	const members = [
		...readMembers(sheet('Mem_Juniors'), 'junior', problems),
		...readMembers(sheet('Member List'), 'senior', problems)
	];
	// The same name twice in one list can't be told apart: both wait for the owners.
	const counts = new Map<string, number>();
	for (const m of members) counts.set(m.key, (counts.get(m.key) ?? 0) + 1);
	for (const m of members)
		if (counts.get(m.key)! > 1) problems.push({ ref: m.ref, code: 'duplicate_name' });
	return {
		members: members.filter((m) => counts.get(m.key) === 1),
		feeMonths: [
			...readFees(sheet('Fee_JNR'), 'junior', problems),
			...readFees(sheet('Fee_SNR'), 'senior', problems)
		],
		receipts: readReceipts(sheet('Receipts'), problems),
		expenses: readExpenses(sheet('Payments'), problems),
		months: readTotals(sheet('Ledger'), problems),
		problems
	};
}
