import type { CellValue, Column, Table } from '#lib/exports/table.ts';
import { formatDate } from '#lib/format.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { m } from '#lib/paraglide/messages.js';
import type { getMatrix, getReport } from './reports.remote';

export type Report = Awaited<ReturnType<typeof getReport>>;
export type Matrix = Awaited<ReturnType<typeof getMatrix>>;
export type ReportKind = Report['kind'];

const named = (x: { nameEn: string; nameHi: string }) =>
	getLocale() === 'hi' ? x.nameHi : x.nameEn;

const col = (key: string, label: string, kind: Column['kind'] = 'text', width?: number) => ({
	key,
	label,
	kind,
	width
});

export const reportTitle: Record<ReportKind | 'fees', () => string> = {
	fees: m.report_fees,
	payments: m.report_payments,
	expenses: m.report_expenses,
	daybook: m.report_daybook,
	ledger: m.report_ledger,
	capital: m.report_capital,
	dues: m.report_dues,
	attendance: m.report_attendance,
	plans: m.report_plans
};

export const reportHint: Record<ReportKind | 'fees', () => string> = {
	fees: m.report_fees_hint,
	payments: m.report_payments_hint,
	expenses: m.report_expenses_hint,
	daybook: m.report_daybook_hint,
	ledger: m.report_ledger_hint,
	capital: m.report_capital_hint,
	dues: m.report_dues_hint,
	attendance: m.report_attendance_hint,
	plans: m.report_plans_hint
};

/** "2026-06" → "Jun 2026" in the reader's language. */
export function monthLabel(month: string, style: 'short' | 'long' = 'short') {
	return new Intl.DateTimeFormat(getLocale() === 'hi' ? 'hi-IN' : 'en-IN', {
		month: style,
		year: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(`${month}-01T00:00:00Z`));
}

const methodName = (method: string) =>
	(
		({ cash: m.method_cash, upi: m.method_upi, bank: m.method_bank }) as Record<
			string,
			() => string
		>
	)[method]?.() ?? method;

const moveName = (kind: string) =>
	(
		({
			investment: m.move_investment,
			withdrawal: m.move_withdrawal,
			deposit: m.move_deposit,
			cash_withdrawal: m.move_cash_withdrawal,
			opening: m.move_opening
		}) as Record<string, () => string>
	)[kind]?.() ?? kind;

const sum = (rows: Record<string, unknown>[], key: string) =>
	rows.reduce((s, r) => s + (typeof r[key] === 'number' ? r[key] : 0), 0);

/** A register as a table: the same model is shown on screen and exported. */
export function reportTable(report: Report, subtitle: string): Table {
	const base = { name: reportTitle[report.kind](), title: reportTitle[report.kind](), subtitle };
	switch (report.kind) {
		case 'payments': {
			const rows = report.rows.map((p) => ({
				date: p.receivedOn,
				receipt: p.receiptNumber,
				payer: p.payer,
				cash: p.voided ? 0 : p.cash,
				upi: p.voided ? 0 : p.upi,
				total: p.voided ? 0 : p.total,
				status: p.voided ? m.status_cancelled() : '',
				id: p.id
			}));
			return {
				...base,
				columns: [
					col('date', m.col_date(), 'date', 13),
					{ ...col('receipt', m.col_receipt(), 'text', 18), keep: true },
					col('payer', m.col_payer(), 'text', 24),
					col('cash', m.col_cash(), 'money'),
					col('upi', m.col_upi(), 'money'),
					col('total', m.col_total(), 'money'),
					col('status', m.col_status(), 'text', 12)
				],
				rows,
				totals: {
					date: m.row_totals(),
					cash: sum(rows, 'cash'),
					upi: sum(rows, 'upi'),
					total: sum(rows, 'total')
				},
				freeze: { columns: 1 }
			};
		}
		case 'expenses': {
			const rows = report.rows.map((e) => ({
				date: e.spentOn,
				kind: named(e),
				paidTo: e.payee ?? '',
				method: methodName(e.method),
				amount: e.reversed ? 0 : e.amount,
				status: e.reversed ? m.status_undone() : '',
				note: e.note ?? ''
			}));
			return {
				...base,
				columns: [
					col('date', m.col_date(), 'date', 13),
					col('kind', m.col_kind(), 'text', 18),
					col('paidTo', m.col_paid_to(), 'text', 20),
					col('method', m.col_method(), 'text', 10),
					col('amount', m.col_amount(), 'money'),
					col('status', m.col_status(), 'text', 10),
					col('note', m.col_note(), 'text', 24)
				],
				rows,
				totals: { date: m.row_totals(), amount: sum(rows, 'amount') },
				freeze: { columns: 1 }
			};
		}
		case 'daybook': {
			const rows = [
				{ date: null, label: m.report_opening(), balance: report.opening },
				...report.rows.map((d) => ({
					date: d.date,
					label: '',
					received: d.received,
					paidOut: d.paidOut,
					net: d.net,
					balance: d.balance
				}))
			];
			return {
				...base,
				columns: [
					col('date', m.col_date(), 'date', 13),
					col('label', '', 'text', 16),
					col('received', m.col_received(), 'money'),
					col('paidOut', m.col_paid_out(), 'money'),
					col('net', m.col_net(), 'money'),
					col('balance', m.col_balance(), 'money')
				],
				rows,
				totals: {
					date: m.row_totals(),
					received: sum(report.rows, 'received'),
					paidOut: sum(report.rows, 'paidOut'),
					net: sum(report.rows, 'net'),
					balance: report.closing
				},
				freeze: { columns: 1 }
			};
		}
		case 'ledger': {
			const rows = report.rows.map((r) => ({ ...r, month: monthLabel(r.month) }));
			return {
				...base,
				columns: [
					col('month', m.col_month(), 'text', 12),
					col('cash', m.col_cash(), 'money'),
					col('upi', m.col_upi(), 'money'),
					col('collected', m.col_collected(), 'money'),
					col('expenses', m.col_expenses(), 'money'),
					col('refunds', m.col_refunds(), 'money'),
					col('surplus', m.col_surplus(), 'money'),
					col('cumulative', m.col_running(), 'money', 16)
				],
				rows,
				totals: {
					month: m.row_totals(),
					cash: sum(rows, 'cash'),
					upi: sum(rows, 'upi'),
					collected: sum(rows, 'collected'),
					expenses: sum(rows, 'expenses'),
					refunds: sum(rows, 'refunds'),
					surplus: sum(rows, 'surplus')
				},
				freeze: { columns: 1 }
			};
		}
		case 'capital': {
			const rows = report.rows.map((c) => ({
				date: c.movedOn,
				kind: moveName(c.kind),
				owner: c.owner ?? '',
				method: c.method ? methodName(c.method) : '',
				amount: c.amount,
				note: c.note ?? ''
			}));
			return {
				...base,
				columns: [
					col('date', m.col_date(), 'date', 13),
					col('kind', m.col_kind(), 'text', 24),
					col('owner', m.col_owner(), 'text', 16),
					col('method', m.col_method(), 'text', 10),
					col('amount', m.col_amount(), 'money'),
					col('note', m.col_note(), 'text', 24)
				],
				rows,
				freeze: { columns: 1 }
			};
		}
		case 'dues': {
			const rows = report.rows.map((d) => ({
				payer: d.payer,
				members: d.members,
				bills: d.bills,
				oldest: d.oldest,
				due: d.due,
				party: d.party
			}));
			return {
				...base,
				columns: [
					col('payer', m.col_payer(), 'text', 22),
					col('members', m.col_members(), 'text', 30),
					col('bills', m.col_bills(), 'number', 8),
					col('oldest', m.col_oldest(), 'date', 14),
					col('due', m.col_due(), 'money')
				],
				rows,
				totals: { payer: m.row_totals(), due: sum(rows, 'due') },
				freeze: { columns: 1 }
			};
		}
		case 'attendance': {
			const rows = report.rows.map((a) => ({
				name: a.fullName,
				group: a.category === 'junior' ? m.category_junior() : m.category_senior(),
				batch: a.batchName ?? '',
				present: a.present,
				absent: a.absent,
				lastPresent: a.lastPresent,
				id: a.memberId
			}));
			return {
				...base,
				columns: [
					col('name', m.col_name(), 'text', 24),
					col('group', m.col_group(), 'text', 10),
					col('batch', m.col_batch(), 'text', 14),
					col('present', m.col_present(), 'number', 8),
					col('absent', m.col_absent(), 'number', 8),
					col('lastPresent', m.col_last_present(), 'date', 14)
				],
				rows,
				totals: {
					name: m.row_totals(),
					present: sum(rows, 'present'),
					absent: sum(rows, 'absent')
				},
				freeze: { columns: 1 }
			};
		}
		case 'plans': {
			const rows = report.rows.map((p) => ({
				members: p.members,
				package: named(p),
				plan: p.kind === 'monthly' ? m.plan_monthly() : m.plan_per_class(),
				rate: p.customRate,
				start: p.startDate,
				ended: p.endedOn,
				paidUntil: p.paidUntil
			}));
			return {
				...base,
				columns: [
					col('members', m.col_members(), 'text', 28),
					col('package', m.col_package(), 'text', 18),
					col('plan', m.col_plan(), 'text', 10),
					col('rate', m.col_rate(), 'money'),
					col('start', m.col_start(), 'date', 13),
					col('ended', m.col_ended(), 'date', 13),
					col('paidUntil', m.col_paid_until(), 'date', 13)
				],
				rows,
				freeze: { columns: 1 }
			};
		}
	}
}

export const feeStateLabel = (state: string | null) =>
	state
		? ((
				{
					paid: m.fee_paid,
					partial: m.fee_partial,
					due: m.fee_due,
					upcoming: m.fee_upcoming,
					break: m.fee_break
				} as Record<string, () => string>
			)[state]?.() ?? '')
		: '';

/**
 * The fee sheet as the Excel workbook had it: names frozen on the left, then a renewal
 * date and fee status column for each month, with the month totals at the bottom.
 */
export function matrixTable(matrix: Matrix, subtitle: string, title = m.report_fees()): Table {
	const columns: Column[] = [
		col('name', m.col_name(), 'text', 24),
		col('group', m.col_group(), 'text', 9),
		col('joined', m.col_joined(), 'date', 12)
	];
	for (const month of matrix.months) {
		columns.push(col(`${month}:date`, `${monthLabel(month)} · ${m.col_date()}`, 'date', 12));
		columns.push(col(`${month}:state`, `${monthLabel(month)} · ${m.col_status()}`, 'text', 11));
	}
	columns.push(col('billed', m.col_billed(), 'money'), col('paid', m.col_paid(), 'money'));
	const rows = matrix.rows.map((r) => {
		const row: Record<string, string | number | null> = {
			name: r.fullName,
			group: r.category === 'junior' ? m.category_junior() : m.category_senior(),
			joined: r.joiningDate,
			id: r.memberId,
			billed: r.billed,
			paid: r.paid
		};
		for (const c of r.cells) {
			row[`${c.month}:date`] = c.date;
			row[`${c.month}:state`] = feeStateLabel(c.state);
		}
		return row;
	});
	const totals: Record<string, string | number | null> = {
		name: m.row_totals(),
		billed: matrix.grand.billed,
		paid: matrix.grand.paid
	};
	return {
		name: title,
		title,
		subtitle,
		columns,
		rows,
		totals,
		freeze: { columns: 1 },
		landscape: true
	};
}

/**
 * The fee sheet for a phone screen: one column per month holding the status, so a year
 * fits in a few swipes. The page draws the renewal date under each status.
 */
export function matrixScreenTable(matrix: Matrix): Table {
	const columns: Column[] = [col('name', m.col_name(), 'text', 24)];
	for (const month of matrix.months) columns.push(col(`${month}:state`, monthLabel(month), 'text'));
	columns.push(col('billed', m.col_billed(), 'money'), col('paid', m.col_paid(), 'money'));
	const rows = matrix.rows.map((r) => {
		const row: Record<string, string | number | null> = {
			name: r.fullName,
			id: r.memberId,
			billed: r.billed,
			paid: r.paid
		};
		for (const c of r.cells) row[`${c.month}:state`] = feeStateLabel(c.state);
		return row;
	});
	return {
		name: m.report_fees(),
		title: m.report_fees(),
		columns,
		rows,
		totals: { name: m.row_totals(), billed: matrix.grand.billed, paid: matrix.grand.paid },
		freeze: { columns: 1 }
	};
}

/**
 * The fee sheet for a printed page: one landscape column per month with the status and
 * renewal date together ("Paid 1 Jun"), so a whole year fits across the page.
 */
export function matrixPrintTable(matrix: Matrix, subtitle: string): Table {
	const short = new Intl.DateTimeFormat(getLocale() === 'hi' ? 'hi-IN' : 'en-IN', {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	});
	const screen = matrixScreenTable(matrix);
	// Names and month statuses are what the sheet is read by, so none of them is shortened.
	const columns = screen.columns.map((c) =>
		c.key === 'name' || c.key.endsWith(':state') ? { ...c, keep: true } : c
	);
	const rows = matrix.rows.map((r, i) => {
		const row = { ...screen.rows[i] };
		for (const c of r.cells) {
			const label = feeStateLabel(c.state);
			row[`${c.month}:state`] =
				label && c.date ? `${label} ${short.format(new Date(`${c.date}T00:00:00Z`))}` : label;
		}
		return row;
	});
	return { ...screen, subtitle, columns, rows, landscape: true };
}

/** Month by month totals of the fee sheet, each shared bill counted once. */
export function matrixTotalsTable(matrix: Matrix): Table {
	const rows = matrix.totals.map((t) => ({ ...t, month: monthLabel(t.month) }));
	return {
		name: `${m.report_fees()} · ${m.row_totals()}`,
		title: `${m.report_fees()} · ${m.row_totals()}`,
		columns: [
			col('month', m.col_month(), 'text', 12),
			col('billed', m.col_billed(), 'money'),
			col('paid', m.col_paid(), 'money'),
			col('due', m.col_due(), 'money')
		],
		rows,
		totals: { month: m.row_totals(), ...matrix.grand },
		freeze: { columns: 1 }
	};
}

export const periodText = (from: string, to: string) =>
	m.report_period({ from: formatDate(from), to: formatDate(to) });

/** What a custom cell snippet receives from ReportTable. */
export type CellArgs = { column: Column; row: Record<string, CellValue>; text: string };
export type SelectChange = Event & { currentTarget: HTMLSelectElement };
export type InputChange = Event & { currentTarget: HTMLInputElement };
