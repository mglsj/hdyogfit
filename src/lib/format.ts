import { getLocale } from '#lib/paraglide/runtime.js';
import type { StudioDate } from '#lib/domain/calendar.ts';
import { waNumber } from '#lib/whatsapp.ts';

const intlLocale = (locale = getLocale()) => (locale === 'hi' ? 'hi-IN' : 'en-IN');

function toUtcDate(date: StudioDate) {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d));
}

/** "Mon, 1 Jun 2026" in the current language. */
export function formatDate(
	date: StudioDate,
	options: Intl.DateTimeFormatOptions = {},
	locale = getLocale()
) {
	return new Intl.DateTimeFormat(intlLocale(locale), {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC',
		...options
	}).format(toUtcDate(date));
}

/** "June 2026" from "2026-06". */
export function formatMonth(month: string) {
	return new Intl.DateTimeFormat(intlLocale(), {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(toUtcDate(`${month}-01`));
}

/** "1 June" without the year, for birthdays. */
export function formatDayMonth(date: StudioDate) {
	return new Intl.DateTimeFormat(intlLocale(), {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	}).format(toUtcDate(date));
}

/** "5:45 am" from "05:45". */
export function formatTime(time: string, locale = getLocale()) {
	const [h, m] = time.split(':').map(Number);
	return new Intl.DateTimeFormat(intlLocale(locale), {
		hour: 'numeric',
		minute: '2-digit',
		timeZone: 'UTC'
	}).format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

export function initials(name: string) {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0].toUpperCase())
		.join('');
}

/** 9876543210 → 98765 43210 (numbers saved with +91 in front work too). */
export function formatPhone(phone: string) {
	const digits = phone.replace(/^\+91/, '');
	return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : phone;
}

/** Numbers are stored as ten digits; calls and chats need India's code in front. */
const international = (phone: string) => waNumber(phone) ?? phone.replace(/\D/g, '');
export const telLink = (phone: string) => `tel:+${international(phone)}`;
export const whatsappLink = (phone: string) => `https://wa.me/${international(phone)}`;

/** Adds whole days to a studio date. */
export function addDays(date: StudioDate, days: number): StudioDate {
	const d = toUtcDate(date);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}
