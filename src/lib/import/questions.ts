/** The import's questions in plain English, for the terminal (scripts/import-ledger.ts). */
import { formatRupees } from '#lib/domain/pricing.ts';
import type { Choice, Issue } from './plan';

/** "April 2026" from 2026-04. */
export function monthLabel(month: string) {
	const [y, m] = month.split('-').map(Number);
	return new Intl.DateTimeFormat('en-IN', {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(Date.UTC(y, m - 1, 1)));
}

const money = (paise: number | undefined) => formatRupees(paise ?? 0);

export function questionText(issue: Issue): string {
	const name = issue.name ?? '';
	const month = issue.month ? monthLabel(issue.month) : '';
	switch (issue.code) {
		case 'unknown_name':
			return `Who is "${name}"?`;
		case 'maybe_existing':
			return `Is ${name} already in the app?`;
		case 'linked_conflict':
			return `${name} in this file has a different phone number from the ${name} imported before. Same person?`;
		case 'paid_no_receipt':
			return `${name}: ${month} is marked Paid but has no receipt.`;
		case 'amount_differs':
			return `${name}: ${month} receipts total ${money(issue.receiptPaise)}, but the price is ${money(issue.pricePaise)}.`;
		case 'no_price':
			return `${name}: no package price for ${month}.`;
		case 'missing_start':
			return `${name}: ${month} has no start date.`;
		case 'missing_joining':
			return `${name} has no joining date.`;
		case 'missing_sheet':
			return 'The sheet is missing or its headings changed.';
		case 'missing_date':
			return 'No date.';
		case 'bad_amount':
			return 'Amount missing or zero.';
		case 'unknown_method':
			return 'Payment method is not Cash or UPI.';
		case 'missing_phone':
			return 'No valid phone number.';
		case 'missing_guardian':
			return 'No parent with both a name and a phone number.';
		case 'duplicate_name':
			return 'The same name appears twice.';
	}
}

export type Answer = { label: string; choice: Choice; target: string | null };

/** Every answer that can be given, one per suggested person. */
export function answers(issue: Issue): Answer[] {
	return issue.choices.flatMap((choice): Answer[] => {
		const one = (label: string) => [{ label, choice, target: null }];
		switch (choice) {
			case 'member':
				return issue.candidates.map((c) => ({
					label: `Same as ${c.name}`,
					choice,
					target: c.target
				}));
			case 'new':
				return one('Add as a new person');
			case 'skip':
				return one('Leave out');
			case 'owed':
				return one(`Bill ${money(issue.pricePaise)} as still owed`);
			case 'receipt':
				return one(`Bill what was paid (${money(issue.receiptPaise)})`);
			case 'price':
				return one(`Bill the price (${money(issue.pricePaise)})`);
			case 'first_month':
				return one(`Use the first paid month (${issue.date ?? ''})`);
		}
	});
}
