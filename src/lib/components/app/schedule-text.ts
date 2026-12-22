import { m } from '#lib/paraglide/messages.js';
import { formatDate, formatTime } from '#lib/format.ts';

const names = [
	m.weekday_1,
	m.weekday_2,
	m.weekday_3,
	m.weekday_4,
	m.weekday_5,
	m.weekday_6,
	m.weekday_7
];

/** "Mon–Sat" for consecutive days, otherwise "Mon, Wed, Fri". */
export function weekdaysText(days: number[]) {
	const sorted = [...days].sort((a, b) => a - b);
	const consecutive = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
	if (consecutive && sorted.length > 2)
		return `${names[sorted[0] - 1]()}–${names[sorted.at(-1)! - 1]()}`;
	return sorted.map((d) => names[d - 1]()).join(', ');
}

export function timingText(s: { weekdays: number[]; startTime: string; endTime: string }) {
	return `${weekdaysText(s.weekdays)} · ${formatTime(s.startTime)} – ${formatTime(s.endTime)}`;
}

/** What a calendar change means for that class: "Studio closed", "New time 7:00–8:00 am". */
export function changeText(
	c: {
		kind: string;
		startTime: string | null;
		endTime: string | null;
		/** The other day of a moved class. */
		otherDate?: string | null;
	},
	locale?: 'en' | 'hi'
) {
	const o = locale ? { locale } : undefined;
	const time =
		c.startTime && c.endTime
			? `${formatTime(c.startTime, locale)}–${formatTime(c.endTime, locale)}`
			: '';
	const day = c.otherDate ? formatDate(c.otherDate, { year: undefined }, locale) : null;
	if (c.kind === 'holiday') return m.change_closed({}, o);
	if (c.kind === 'cancelled' && day) return m.change_moved_to({ day }, o);
	if (c.kind === 'cancelled') return m.class_cancelled({}, o);
	if (c.kind === 'rescheduled') return m.change_moved({ time }, o);
	if (day) return m.change_moved_from({ day, time }, o);
	return m.change_extra({ time }, o);
}
