import type { StudioDate } from './calendar';

export const CATEGORIES = ['junior', 'senior'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Someone to call about a member: a guardian for a kid, an emergency contact for an adult. */
export type GuardianDraft = {
	guardianMemberId?: string | null;
	name?: string | null;
	phone?: string | null;
	/** Kids' guardians only: whoever signs in with it sees the child. */
	email?: string | null;
	relation?: string | null;
};

export type MemberDraft = {
	fullName: string;
	/** Optional: some people never gave one. Kids can't have one; their guardians do. */
	phone?: string | null;
	email?: string | null;
	joiningDate: StudioDate;
	category: Category;
	defaultBatchId: string;
	guardians: GuardianDraft[];
};

export type MemberIssue = {
	field:
		'fullName' | 'phone' | 'email' | 'joiningDate' | 'category' | 'defaultBatchId' | 'guardians';
	code:
		| 'required'
		| 'invalid_phone'
		| 'invalid_email'
		| 'kid_contact'
		| 'guardian_required'
		| 'guardian_incomplete'
		| 'contact_incomplete';
};

/** Indian mobile numbers are kept as just their ten digits; anything else is null. */
export function normalizePhone(input: string): string | null {
	let digits = input.replace(/\D/g, '');
	if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
	if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
	return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/** The one person with this number, or nothing if nobody or several people share it. */
export function onlyOneWithPhone<T extends { phone: string | null }>(
	people: T[],
	phone: string
): T | undefined {
	const typed = normalizePhone(phone);
	const found = typed ? people.filter((p) => p.phone && normalizePhone(p.phone) === typed) : [];
	return found.length === 1 ? found[0] : undefined;
}

/** An email decides who can sign in, so a half-typed one is refused. */
export const isEmail = (input: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.trim());

function isCompleteGuardian(g: GuardianDraft): boolean {
	if (g.guardianMemberId) return true;
	return Boolean(g.name?.trim()) && Boolean(g.phone && normalizePhone(g.phone));
}

/** Business-rule problems with a member registration; empty means it can be saved. */
export function memberIssues(draft: MemberDraft): MemberIssue[] {
	const issues: MemberIssue[] = [];
	if (!draft.fullName.trim()) issues.push({ field: 'fullName', code: 'required' });
	if (draft.phone?.trim() && !normalizePhone(draft.phone)) {
		issues.push({ field: 'phone', code: 'invalid_phone' });
	}
	if (draft.email?.trim() && !isEmail(draft.email)) {
		issues.push({ field: 'email', code: 'invalid_email' });
	}
	if (!draft.joiningDate) issues.push({ field: 'joiningDate', code: 'required' });
	if (!draft.defaultBatchId) issues.push({ field: 'defaultBatchId', code: 'required' });

	if (draft.category === 'junior') {
		if (draft.phone?.trim()) issues.push({ field: 'phone', code: 'kid_contact' });
		if (draft.email?.trim()) issues.push({ field: 'email', code: 'kid_contact' });
		if (draft.guardians.length === 0) {
			issues.push({ field: 'guardians', code: 'guardian_required' });
		} else if (!draft.guardians.every(isCompleteGuardian)) {
			issues.push({ field: 'guardians', code: 'guardian_incomplete' });
		} else if (draft.guardians.some((g) => g.email?.trim() && !isEmail(g.email))) {
			issues.push({ field: 'guardians', code: 'invalid_email' });
		}
	} else if (!draft.guardians.every((g) => g.guardianMemberId || normalizePhone(g.phone ?? ''))) {
		issues.push({ field: 'guardians', code: 'contact_incomplete' });
	}
	return issues;
}

/** Whole years between a birth date and a studio date. */
export function ageOn(dateOfBirth: StudioDate, date: StudioDate): number {
	const [by, bm, bd] = dateOfBirth.split('-').map(Number);
	const [y, m, d] = date.split('-').map(Number);
	const hadBirthday = m > bm || (m === bm && d >= bd);
	return y - by - (hadBirthday ? 0 : 1);
}

export const MISSING_DETAILS = [
	'phone',
	'email',
	'emergency',
	'emergencyName',
	'dateOfBirth',
	'gender',
	'address'
] as const;
export type MissingDetail = (typeof MISSING_DETAILS)[number];

/**
 * What nobody has filled in yet. For kids, `phone` and `email` mean a guardian's, and the
 * guardians are the emergency contacts.
 */
export function missingDetails(member: {
	category: Category;
	phone: string | null;
	email: string | null;
	dateOfBirth: StudioDate | null;
	gender: string | null;
	address: string | null;
	guardians: { name: string | null; phone: string | null; email: string | null }[];
}): MissingDetail[] {
	const kid = member.category === 'junior';
	const contacts = kid ? member.guardians : [member];
	const has: Record<MissingDetail, boolean> = {
		phone: contacts.some((c) => c.phone),
		email: contacts.some((c) => c.email),
		emergency: kid || member.guardians.some((g) => g.phone),
		emergencyName: kid || member.guardians.every((g) => g.name),
		dateOfBirth: Boolean(member.dateOfBirth),
		gender: Boolean(member.gender),
		address: Boolean(member.address?.trim())
	};
	return MISSING_DETAILS.filter((detail) => !has[detail]);
}

export const CHECK_CODES = [
	'birth_date',
	'adult_age',
	'kid_age',
	'same_name',
	'own_number',
	'same_contact',
	'other_name',
	'is_member'
] as const;
/** Something in a record that looks wrong, and the words needed to explain it. */
export type RecordCheck = {
	code: (typeof CHECK_CODES)[number];
	/** The birth date in question. */
	date?: StudioDate;
	age?: number;
	/** The contact in question, and what else they are called. */
	name?: string;
	other?: string;
};

type CheckedPerson = {
	id: string;
	fullName: string;
	category: Category;
	phone: string | null;
	joiningDate: StudioDate;
	dateOfBirth: StudioDate | null;
	/** `memberId` when the contact is already linked to their own page. */
	guardians: { memberId: string | null; name: string | null; phone: string | null }[];
};

const plainName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const firstName = (name: string) => plainName(name).split(' ')[0];

/**
 * Details that are probably mistakes, by member id. These are hints for an owner to look at:
 * nothing is changed or refused because of them, so each rule stays quiet when in doubt.
 */
export function recordChecks(
	people: CheckedPerson[],
	today: StudioDate
): Map<string, RecordCheck[]> {
	const adults = people.filter((p) => p.category === 'senior');
	const sameName = new Map<string, CheckedPerson[]>();
	const namesByPhone = new Map<string, Map<string, string>>();
	for (const person of people) {
		const key = plainName(person.fullName);
		sameName.set(key, [...(sameName.get(key) ?? []), person]);
		for (const g of person.guardians) {
			if (g.memberId || !g.name?.trim() || !g.phone) continue;
			const names = namesByPhone.get(g.phone) ?? new Map<string, string>();
			names.set(plainName(g.name), g.name.trim());
			namesByPhone.set(g.phone, names);
		}
	}

	const found = new Map<string, RecordCheck[]>();
	for (const person of people) {
		const checks: RecordCheck[] = [];
		const born = person.dateOfBirth;
		if (born) {
			const age = ageOn(born, today);
			if (born > today || born >= person.joiningDate || age > 100) {
				checks.push({ code: 'birth_date', date: born });
			} else if (person.category === 'senior' && age < 15) {
				checks.push({ code: 'adult_age', age });
			} else if (person.category === 'junior' && age > 16) {
				checks.push({ code: 'kid_age', age });
			}
		}
		// Two people can share a name; different birth dates show that they do.
		const twin = sameName
			.get(plainName(person.fullName))
			?.some((p) => p.id !== person.id && !(born && p.dateOfBirth && p.dateOfBirth !== born));
		if (twin) checks.push({ code: 'same_name' });

		const seen = new Set<string>();
		for (const g of person.guardians) {
			if (!g.phone) continue;
			const name = g.name?.trim() || undefined;
			if (seen.has(g.phone)) checks.push({ code: 'same_contact', name });
			seen.add(g.phone);
			if (g.memberId) continue;
			if (g.phone === person.phone) {
				checks.push({ code: 'own_number', name });
				continue;
			}
			// The same rule as the form's "Use their details", but a shared phone isn't enough
			// when the names differ: a couple often gives one number.
			const adult = onlyOneWithPhone(adults, g.phone);
			if (adult && (!name || firstName(name) === firstName(adult.fullName))) {
				checks.push({ code: 'is_member', name, other: adult.fullName });
				continue;
			}
			const other = [...(namesByPhone.get(g.phone) ?? [])].find(
				([key]) => name && key !== plainName(name)
			)?.[1];
			if (other) checks.push({ code: 'other_name', name, other });
		}
		if (checks.length) found.set(person.id, checks);
	}
	return found;
}

/** Kids aged 15–16 should be reviewed by an owner. Category never changes automatically. */
export function categoryReviewDue(
	member: { category: Category; dateOfBirth: StudioDate | null },
	today: StudioDate
): boolean {
	if (member.category !== 'junior' || !member.dateOfBirth) return false;
	const age = ageOn(member.dateOfBirth, today);
	return age >= 15 && age <= 16;
}

function isLeapYear(year: number) {
	return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function birthdayIn(year: number, month: number, day: number) {
	// 29 February birthdays fall on 28 February in non-leap years.
	const d = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
	return Date.UTC(year, month - 1, d);
}

/** Days from `today` until the next birthday; 0 means today. */
export function daysUntilBirthday(dateOfBirth: StudioDate, today: StudioDate): number {
	const [, bm, bd] = dateOfBirth.split('-').map(Number);
	const [y, m, d] = today.split('-').map(Number);
	const now = Date.UTC(y, m - 1, d);
	let next = birthdayIn(y, bm, bd);
	if (next < now) next = birthdayIn(y + 1, bm, bd);
	return Math.round((next - now) / 86_400_000);
}
