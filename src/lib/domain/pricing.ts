import { versionOn, type StudioDate } from './calendar';

export type PriceVersion = {
	effectiveFrom: StudioDate;
	perClassPaise: number;
	monthlyPaise: number;
};

/** The price version in force on a date. */
export function priceOn<T extends PriceVersion>(versions: T[], date: StudioDate): T | undefined {
	return versionOn(versions, date);
}

const wholeRupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat('en-IN', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

/** ₹1,40,000 style, showing paise only when there are some. */
export function formatRupees(paise: number): string {
	const sign = paise < 0 ? '-' : '';
	const abs = Math.abs(paise);
	const text = abs % 100 === 0 ? wholeRupees.format(abs / 100) : withPaise.format(abs / 100);
	return `${sign}₹${text}`;
}

/** Parses what a person types ("1,400", "20.5") into paise, or null if it is not a valid amount. */
export function rupeesToPaise(input: string): number | null {
	const amount = input.trim().replace(/^₹\s*/, '');
	const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/;
	if (!valid.test(amount)) return null;
	const [whole, fraction = ''] = amount.replaceAll(',', '').split('.');
	const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
	return paise <= 2147483647 ? paise : null;
}
