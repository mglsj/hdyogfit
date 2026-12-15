import { m } from '#lib/paraglide/messages.js';
import { formatTime } from '#lib/format.ts';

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

export function eligibilityText(e: 'all' | 'junior' | 'senior') {
	return e === 'all'
		? m.eligibility_all()
		: e === 'junior'
			? m.eligibility_junior()
			: m.eligibility_senior();
}
