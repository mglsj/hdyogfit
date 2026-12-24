import { expect, it } from 'vitest';
import { billModel, statementModel, type BillDoc, type StatementDoc } from './documents';

const studio = { name: 'Lotus', address: '', phone: '', upiId: '', upiName: '' };

it('dates refunds and shows gross payments, refunds and money kept', () => {
	const paid: StatementDoc['payments'][number] = {
		id: 'p1',
		opId: 'op1',
		party: 'member:1',
		receiptNumber: 'R1',
		receivedOn: '2026-06-01',
		totalPaise: 150000,
		note: null,
		snapshot: {},
		journalId: null,
		createdBy: null,
		createdAt: new Date(),
		voidedAt: null,
		voidedBy: null,
		voidReason: null,
		replacedById: null,
		legs: []
	};
	const doc = statementModel(
		{
			studio,
			party: paid.party,
			name: 'Pia',
			members: [],
			bills: [],
			payments: [paid, { ...paid, id: 'p2', receiptNumber: 'R2', voidedAt: new Date() }],
			refunds: [{ movedOn: '2026-06-03', amountPaise: 50000 }],
			credit: 100000,
			due: 0
		},
		'2026-06-04'
	);
	expect(doc.rows.map((row) => row.amount)).toEqual(['− ₹1,500', '₹500']);
	expect(doc.rows[1].label).toContain('3');
	expect(doc.totals.map((row) => row.amount)).toEqual([
		'₹0',
		'₹1,500',
		'₹500',
		'₹1,000',
		'₹1,000',
		'₹0'
	]);
});

it('prints a cancelled bill without a paid stamp', () => {
	const bill: BillDoc = {
		id: 'bill',
		number: 'B1',
		kind: 'day',
		issuedOn: '2026-06-01',
		serviceFrom: '2026-06-01',
		serviceTo: '2026-06-02',
		party: 'member:1',
		payer: { name: 'Pia', members: [] },
		snapshot: { members: [], package: { nameEn: '', nameHi: '' }, plan: 'per_class' },
		adjusted: true,
		state: 'cancelled',
		total: 0,
		paid: 0,
		due: 0,
		settlements: [],
		studio
	};
	expect(billModel(bill).stamp?.tone).toBe('void');
	expect(billModel({ ...bill, state: 'paid', total: 5000, paid: 5000 }).stamp?.tone).toBe('paid');
});
