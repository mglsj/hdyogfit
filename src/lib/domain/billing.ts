import type { StudioDate } from './calendar';

// ─── Monthly memberships ─────────────────────────────────────────────────────

/** A paid month: covers `from` and every day before `to` (the next renewal date). */
export type Period = { from: StudioDate; to: StudioDate };

const daysInMonth = (year: number, month: number) =>
	new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * The anchor date moved on by whole months, keeping the anchor's day of month and
 * clamping only when a month is shorter (31 Jan → 28/29 Feb → 31 Mar).
 */
export function addMonthsAnchored(anchor: StudioDate, months: number): StudioDate {
	const [y, m, d] = anchor.split('-').map(Number);
	const index = y * 12 + (m - 1) + months;
	const year = Math.floor(index / 12);
	const month = (index % 12) + 1;
	const day = Math.min(d, daysInMonth(year, month));
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The first anchored renewal date after a period that starts on `from`. */
export function nextRenewal(anchor: StudioDate, from: StudioDate): StudioDate {
	for (let n = 1; ; n++) {
		const candidate = addMonthsAnchored(anchor, n);
		if (candidate > from) return candidate;
	}
}

/**
 * Periods are oldest first. Only the latest run has a stored anchor; an older one goes back to
 * the first month that followed a gap, or that an owner restarted (`restarts` are those days).
 */
export function renewalAnchor(
	periods: readonly Period[],
	expiry: StudioDate,
	latest: StudioDate,
	restarts: ReadonlySet<StudioDate> = new Set()
) {
	let i = periods.findIndex((p) => p.to === expiry);
	if (i < 0 || i === periods.length - 1) return latest;
	while (i > 0 && periods[i - 1].to === periods[i].from && !restarts.has(periods[i].from)) i--;
	return periods[i].from;
}

/** The paid period that covers a date, if any. Gaps between periods are lapses. */
export function coverageOn(periods: readonly Period[], date: StudioDate): Period | undefined {
	return periods.find((p) => p.from <= date && date < p.to);
}

/** True when a proposed period shares any day with one already paid. */
export function overlapsAny(periods: readonly Period[], proposed: Period): boolean {
	return periods.some((p) => p.from < proposed.to && proposed.from < p.to);
}

/** Whole days from one studio date to another. */
export function daysBetween(from: StudioDate, to: StudioDate): number {
	return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** Renewal falls within the next seven days (today included). */
export function renewalSoon(renewsOn: StudioDate, today: StudioDate): boolean {
	const days = daysBetween(today, renewsOn);
	return days >= 0 && days <= 7;
}

// ─── Per-class (daily) rates ─────────────────────────────────────────────────

/** A per-class plan: one member, or an owner-chosen pair with its own pair price. */
export type DailyPlan = { memberIds: string[]; pairRatePaise: number | null };

/**
 * What a per-class plan should have been charged for one studio date in total.
 * One attendee pays their own rate; both members of a pair on the same day pay the
 * pair price, whichever batches they came to. Callers bill the difference from what
 * was already charged, so later arrivals and corrections only move the gap.
 */
export function dayTarget(
	plan: DailyPlan,
	individualRates: Record<string, number>,
	present: ReadonlySet<string>
): number {
	const attending = plan.memberIds.filter((id) => present.has(id));
	if (attending.length === 0) return 0;
	if (attending.length === plan.memberIds.length && plan.memberIds.length > 1) {
		return plan.pairRatePaise ?? 0;
	}
	return attending.reduce((sum, id) => sum + (individualRates[id] ?? 0), 0);
}
