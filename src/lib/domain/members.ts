import type { StudioDate } from './calendar';

export const CATEGORIES = ['junior', 'senior'] as const;
export type Category = (typeof CATEGORIES)[number];

export type GuardianDraft = {
	guardianMemberId?: string | null;
	name?: string | null;
	phone?: string | null;
	relation?: string | null;
};

export type MemberDraft = {
	fullName: string;
	/** Optional: some people never gave one. */
	phone?: string | null;
	joiningDate: StudioDate;
	category: Category;
	defaultBatchId: string;
	guardians: GuardianDraft[];
};

export type MemberIssue = {
	field: 'fullName' | 'phone' | 'joiningDate' | 'category' | 'defaultBatchId' | 'guardians';
	code: 'required' | 'invalid_phone' | 'guardian_required' | 'guardian_incomplete';
};

/** Indian mobile numbers are kept as just their ten digits; anything else is null. */
export function normalizePhone(input: string): string | null {
	let digits = input.replace(/\D/g, '');
	if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
	if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
	return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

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
	if (!draft.joiningDate) issues.push({ field: 'joiningDate', code: 'required' });
	if (!draft.defaultBatchId) issues.push({ field: 'defaultBatchId', code: 'required' });

	if (draft.category === 'junior') {
		if (draft.guardians.length === 0) {
			issues.push({ field: 'guardians', code: 'guardian_required' });
		} else if (!draft.guardians.every(isCompleteGuardian)) {
			issues.push({ field: 'guardians', code: 'guardian_incomplete' });
		}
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

/** Juniors aged 15–16 should be reviewed by an owner. Category never changes automatically. */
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
