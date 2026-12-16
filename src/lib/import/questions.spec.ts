import { describe, expect, it } from 'vitest';
import { answers, monthLabel, questionText } from './questions';
import type { Issue } from './plan';

const issue = (over: Partial<Issue>): Issue => ({
	key: 'k',
	ref: { sheet: 'Fee_JNR', row: 4 },
	code: 'amount_differs',
	candidates: [],
	choices: [],
	decided: null,
	...over
});

describe('import questions', () => {
	it('says which month and both amounts, and offers each way to bill it', () => {
		const q = issue({
			name: 'Asha Verma',
			month: '2026-05',
			receiptPaise: 150000,
			pricePaise: 80000,
			choices: ['receipt', 'price', 'skip']
		});
		expect(questionText(q)).toBe(
			'Asha Verma: May 2026 receipts total ₹1,500, but the price is ₹800.'
		);
		expect(answers(q).map((a) => a.label)).toEqual([
			'Bill what was paid (₹1,500)',
			'Bill the price (₹800)',
			'Leave out'
		]);
	});

	it('offers one answer per suggested person, carrying who they are', () => {
		const q = issue({
			code: 'unknown_name',
			name: 'Asha V',
			candidates: [
				{ target: 'member:senior:ASHA VERMA', name: 'Asha Verma' },
				{ target: 'id:m1', name: 'Asha Varma' }
			],
			choices: ['member', 'skip']
		});
		expect(answers(q)).toEqual([
			{ label: 'Same as Asha Verma', choice: 'member', target: 'member:senior:ASHA VERMA' },
			{ label: 'Same as Asha Varma', choice: 'member', target: 'id:m1' },
			{ label: 'Leave out', choice: 'skip', target: null }
		]);
	});

	it('names months in full', () => {
		expect(monthLabel('2027-01')).toBe('January 2027');
	});
});
