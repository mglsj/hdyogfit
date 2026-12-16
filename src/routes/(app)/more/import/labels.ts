import type { Choice, Issue } from '#lib/import/plan.ts';
import { formatRupees } from '#lib/domain/pricing.ts';
import { formatDate } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';

/** "April 2026" from 2026-04. */
export const monthLabel = (month: string) =>
	formatDate(`${month}-01`, { weekday: undefined, day: undefined, month: 'long' });

const money = (paise: number | undefined) => formatRupees(paise ?? 0);

/** The question as the owners read it. */
export function issueTitle(issue: Issue): string {
	const name = issue.name ?? '';
	const month = issue.month ? monthLabel(issue.month) : '';
	switch (issue.code) {
		case 'unknown_name':
			return m.import_q_unknown_name({ name });
		case 'maybe_existing':
			return m.import_q_maybe_existing({ name });
		case 'paid_no_receipt':
			return m.import_q_paid_no_receipt({ name, month });
		case 'amount_differs':
			return m.import_q_amount_differs({
				name,
				month,
				receipt: money(issue.receiptPaise),
				price: money(issue.pricePaise)
			});
		case 'no_price':
			return m.import_q_no_price({ name, month });
		case 'missing_start':
			return m.import_q_missing_start({ name, month });
		case 'missing_joining':
			return m.import_q_missing_joining({ name });
		case 'linked_conflict':
			return m.import_q_linked_conflict({ name });
		case 'missing_sheet':
			return m.import_p_missing_sheet();
		case 'missing_date':
			return m.import_p_missing_date();
		case 'bad_amount':
			return m.import_p_bad_amount();
		case 'unknown_method':
			return m.import_p_unknown_method();
		case 'missing_phone':
			return m.import_p_missing_phone();
		case 'missing_guardian':
			return m.import_p_missing_guardian();
		case 'duplicate_name':
			return m.import_p_duplicate_name();
	}
}

export type Option = { value: string; label: string; choice: Choice; target: string | null };

/** Every answer the owners can give, one option per suggested person. */
export function issueOptions(issue: Issue): Option[] {
	return issue.choices.flatMap((choice): Option[] => {
		switch (choice) {
			case 'member':
				return issue.candidates.map((c) => ({
					value: `member|${c.target}`,
					label: m.import_c_member({ name: c.name }),
					choice,
					target: c.target
				}));
			case 'new':
				return [{ value: choice, label: m.import_c_new(), choice, target: null }];
			case 'skip':
				return [{ value: choice, label: m.import_c_skip(), choice, target: null }];
			case 'owed':
				return [
					{
						value: choice,
						label: m.import_c_owed({ amount: money(issue.pricePaise) }),
						choice,
						target: null
					}
				];
			case 'receipt':
				return [
					{
						value: choice,
						label: m.import_c_receipt({ amount: money(issue.receiptPaise) }),
						choice,
						target: null
					}
				];
			case 'first_month':
				return [
					{
						value: choice,
						label: m.import_c_first_month({ date: issue.date ? formatDate(issue.date) : '' }),
						choice,
						target: null
					}
				];
			case 'price':
				return [
					{
						value: choice,
						label: m.import_c_price({ amount: money(issue.pricePaise) }),
						choice,
						target: null
					}
				];
		}
	});
}

/** The reason a record could not be brought in, in words. */
export function failureText(code: string): string {
	const translate = (m as unknown as Record<string, (() => string) | undefined>)[`err_${code}`];
	return translate ? translate() : m.something_wrong();
}
