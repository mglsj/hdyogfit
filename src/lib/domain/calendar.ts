/** A studio calendar date in Asia/Kolkata, formatted YYYY-MM-DD. */
export type StudioDate = string;

export const STUDIO_TIME_ZONE = 'Asia/Kolkata';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
	timeZone: STUDIO_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Who a batch is open to. */
export const ELIGIBILITIES = ['all', 'junior', 'senior'] as const;
export type Eligibility = (typeof ELIGIBILITIES)[number];

export type ScheduleVersion = {
	effectiveFrom: StudioDate;
	weekdays: number[];
	startTime: string;
	endTime: string;
};

export type BatchPlan = {
	id: string;
	activeFrom: StudioDate;
	activeUntil: StudioDate | null;
	schedules: ScheduleVersion[];
};

export type CalendarException = {
	date: StudioDate;
	/** null applies to every batch (a studio-wide holiday). */
	batchId: string | null;
	kind: 'holiday' | 'cancelled' | 'rescheduled' | 'special';
	startTime?: string | null;
	endTime?: string | null;
	/** Set when a class was moved: on its new day (`special`) the day it came from, and back. */
	otherDate?: StudioDate | null;
	reason: string | null;
};

export type PlannedSession = {
	batchId: string;
	date: StudioDate;
	startTime: string;
	endTime: string;
	status: 'scheduled' | 'cancelled' | 'rescheduled' | 'special';
	reason: string | null;
};

export function weekdayOf(date: StudioDate): Weekday {
	const [y, m, d] = date.split('-').map(Number);
	const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
	return (day === 0 ? 7 : day) as Weekday;
}

/**
 * The version in force on a date: the latest one that has started. Timetables and prices
 * are both kept as dated versions, so past dates always read the version they had.
 */
export function versionOn<T extends { effectiveFrom: StudioDate }>(
	versions: readonly T[],
	date: StudioDate
): T | undefined {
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

/** The schedule version in force on a date. */
export function scheduleOn(batch: BatchPlan, date: StudioDate): ScheduleVersion | undefined {
	return versionOn(batch.schedules, date);
}

/** Every class planned for one studio date, in batch order. */
export function sessionsOn(
	date: StudioDate,
	batches: BatchPlan[],
	exceptions: CalendarException[]
): PlannedSession[] {
	const weekday = weekdayOf(date);
	const today = exceptions.filter((e) => e.date === date);
	const holiday = today.find((e) => e.kind === 'holiday' && e.batchId === null);
	const sessions: PlannedSession[] = [];
	for (const batch of batches) {
		if (date < batch.activeFrom || (batch.activeUntil && date > batch.activeUntil)) continue;
		const own = today.filter((e) => e.batchId === batch.id);
		const special = own.find((e) => e.kind === 'special');
		const schedule = scheduleOn(batch, date);
		const regular = schedule?.weekdays.includes(weekday) ? schedule : undefined;

		// A class moved here keeps its time even if the timetable later gains this weekday.
		if (special && (!regular || special.otherDate)) {
			sessions.push({
				batchId: batch.id,
				date,
				startTime: special.startTime ?? '00:00',
				endTime: special.endTime ?? '00:00',
				status: 'special',
				reason: special.reason
			});
			continue;
		}
		if (!regular) continue;

		const cancelled = holiday ?? own.find((e) => e.kind === 'cancelled' || e.kind === 'holiday');
		const moved = own.find((e) => e.kind === 'rescheduled');
		const session: PlannedSession = {
			batchId: batch.id,
			date,
			startTime: regular.startTime,
			endTime: regular.endTime,
			status: 'scheduled',
			reason: null
		};
		if (cancelled) {
			session.status = 'cancelled';
			session.reason = cancelled.reason;
		} else if (moved) {
			session.status = 'rescheduled';
			session.startTime = moved.startTime ?? regular.startTime;
			session.endTime = moved.endTime ?? regular.endTime;
			session.reason = moved.reason;
		}
		sessions.push(session);
	}
	return sessions;
}

/** The studio's local date at the given instant. */
export function studioToday(now: Date = new Date()): StudioDate {
	return dateFormatter.format(now);
}
