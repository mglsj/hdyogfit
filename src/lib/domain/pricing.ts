import type { StudioDate } from './calendar';

export type PriceVersion = {
	effectiveFrom: StudioDate;
	perClassPaise: number;
	monthlyPaise: number;
};

/** The price version in force on a date: the latest one that has started. */
export function priceOn<T extends PriceVersion>(versions: T[], date: StudioDate): T | undefined {
	let current: T | undefined;
	for (const version of versions) {
		if (
			version.effectiveFrom <= date &&
			(!current || version.effectiveFrom > current.effectiveFrom)
		) {
			current = version;
		}
	}
	return current;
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
	const cleaned = input.replace(/[₹,\s]/g, '');
	if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
	const [whole, fraction = ''] = cleaned.split('.');
	return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
