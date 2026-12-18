import { m } from '#lib/paraglide/messages.js';
import type { Eligibility } from '#lib/domain/calendar.ts';
import type { Category } from '#lib/domain/members.ts';
import type { Role } from '#lib/domain/permissions.ts';

/**
 * One translated label per value of each studio choice. Pages show a value with
 * `label[value]()` and build radio cards with `optionsOf`, so wording lives in one place.
 */
type Labels<T extends string> = Record<T, () => string>;

export const categoryLabel: Labels<Category> = {
	senior: m.category_senior,
	junior: m.category_junior
};

export const genderLabel = {
	female: m.gender_female,
	male: m.gender_male,
	other: m.gender_other
};

export const eligibilityLabel: Labels<Eligibility> = {
	all: m.eligibility_all,
	junior: m.eligibility_junior,
	senior: m.eligibility_senior
};

export type ExceptionKind = 'holiday' | 'cancelled' | 'rescheduled' | 'special';
export const kindLabel: Labels<ExceptionKind> = {
	holiday: m.kind_holiday,
	cancelled: m.kind_cancelled,
	rescheduled: m.kind_rescheduled,
	special: m.kind_special
};

/** Long role descriptions, as on the invite form (most common first). */
export const roleLabel: Labels<Role> = {
	client: m.role_client,
	instructor: m.role_instructor,
	owner: m.role_owner
};

export const roleShortLabel: Labels<Role> = {
	client: m.role_client_short,
	instructor: m.role_instructor_short,
	owner: m.role_owner_short
};

/** Radio-card options in the order the labels are listed. */
export function optionsOf<T extends string>(labels: Labels<T>) {
	return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value]() }));
}

/** A choice handler that writes the picked value into a remote form field. */
export function setField<T>(field: { set(value: T): void }) {
	return (value: T) => field.set(value);
}
