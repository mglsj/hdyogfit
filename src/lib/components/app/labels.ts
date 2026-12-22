import { m } from '#lib/paraglide/messages.js';
import { formatDate } from '#lib/format.ts';
import type { Eligibility } from '#lib/domain/calendar.ts';
import type { Category, MissingDetail, RecordCheck } from '#lib/domain/members.ts';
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

/** What a member's record can lack; for kids, phone and email are a guardian's. */
export const missingLabel: Labels<MissingDetail> = {
	phone: m.missing_phone,
	email: m.missing_email,
	emergency: m.missing_emergency,
	emergencyName: m.missing_emergency_name,
	dateOfBirth: m.missing_dob,
	gender: m.missing_gender,
	address: m.missing_address
};

/** Why a record looks wrong, in a sentence. */
export function checkLabel({ code, date, age = 0, name, other = '' }: RecordCheck): string {
	const contact = name ?? m.check_contact();
	switch (code) {
		case 'birth_date':
			return m.check_birth_date({ date: date ? formatDate(date) : '' });
		case 'adult_age':
			return m.check_adult_age({ age });
		case 'kid_age':
			return m.check_kid_age({ age });
		case 'same_name':
			return m.check_same_name();
		case 'own_number':
			return m.check_own_number({ contact });
		case 'same_contact':
			return m.check_same_contact({ contact });
		case 'other_name':
			return m.check_other_name({ contact, other });
		case 'is_member':
			return name ? m.check_is_member({ contact, other }) : m.check_number_is_member({ other });
	}
}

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

/** What an owner can add to the calendar; `moved` is saved as one class off and one on. */
export type ExceptionKind = 'holiday' | 'cancelled' | 'moved' | 'rescheduled' | 'special';
export const kindLabel: Labels<ExceptionKind> = {
	holiday: m.kind_holiday,
	cancelled: m.kind_cancelled,
	moved: m.kind_moved,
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

/** What to call someone's role, telling superadmins from other owners. */
export const personRole = (person: { role: Role; superadmin: boolean }) =>
	person.superadmin ? m.role_superadmin_short() : roleShortLabel[person.role]();

/** Radio-card options in the order the labels are listed. */
export function optionsOf<T extends string>(labels: Labels<T>) {
	return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value]() }));
}

/** A choice handler that writes the picked value into a remote form field. */
export function setField<T>(field: { set(value: T): void }) {
	return (value: T) => field.set(value);
}

const tones = {
	senior: {
		female: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-100',
		male: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100'
	},
	junior: {
		female: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100',
		male: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-100'
	}
} as const;

/** Avatar colours, so seniors and juniors, women and men, are told apart at a glance. */
export function avatarTone(category: Category, gender?: string | null): string {
	return gender === 'female' || gender === 'male'
		? tones[category][gender]
		: 'bg-accent text-accent-foreground';
}
