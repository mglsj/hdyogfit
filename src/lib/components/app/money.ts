import { addDays, formatDate } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';
import type { StudioDate } from '#lib/domain/calendar.ts';

type BillLike = { kind: 'day' | 'visit' | 'month'; serviceFrom: StudioDate; serviceTo: StudioDate };

const short = (date: StudioDate) => formatDate(date, { weekday: undefined });

/** "Class on 1 Jun 2026", or "1 Jun 2026 to 30 Jun 2026" for a paid month. */
export function billLabel(b: BillLike) {
	if (b.kind === 'month') {
		return m.bill_kind_month({ from: short(b.serviceFrom), to: short(addDays(b.serviceTo, -1)) });
	}
	if (b.kind === 'visit') return m.bill_kind_visit({ date: short(b.serviceFrom) });
	return m.bill_kind_day({ date: short(b.serviceFrom) });
}

/** "1 Dec, 3 Dec and 4 more days": enough to recognise the visits without a wall of dates. */
export function dayList(dates: StudioDate[], all = false) {
	if (all) return dates.map(short).join(', ');
	const shown = dates.slice(0, 3).map(short).join(', ');
	return dates.length > 3 ? `${shown} ${m.home_more_days({ count: dates.length - 3 })}` : shown;
}

export const billState = {
	paid: m.bill_state_paid,
	partial: m.bill_state_partial,
	due: m.bill_state_due,
	cancelled: m.bill_state_cancelled
} as const;

export const stateTone = {
	paid: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
	partial: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
	due: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
	cancelled: 'bg-muted text-muted-foreground'
} as const;

export const methodLabel = { cash: m.method_cash, upi: m.method_upi, bank: m.method_bank } as const;

/** File names without slashes: HYF-2026-27-0001.pdf */
export const pdfName = (number: string) => `${number.replaceAll('/', '-')}.pdf`;
