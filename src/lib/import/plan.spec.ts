import { describe, expect, it } from 'vitest';
import { readLedger } from './ledger';
import { planImport, type Decision, type Existing } from './plan';
import { syntheticLedger } from './testing';

const TARA = 'member:junior:TARA SINGH';
const VEER = 'member:junior:VEER SINGH';
const KAVYA = 'member:senior:KAVYA RAO';

const settings = { juniorBatchId: 'batch-evening', seniorBatchId: 'batch-morning' };
const existing = (over: Partial<Existing> = {}): Existing => ({
	members: [],
	prices: [
		{ packageId: 'junior', effectiveFrom: '2026-01-01', monthlyPaise: 100000 },
		{ packageId: 'senior', effectiveFrom: '2026-01-01', monthlyPaise: 120000 }
	],
	batches: [],
	linked: new Map(),
	...over
});
const plan = (decisions: Decision[] = [], over: Partial<Existing> = {}) =>
	planImport(readLedger(syntheticLedger()), existing(over), decisions, settings);

describe('planImport', () => {
	it('makes new members with the default batch for their category', () => {
		const p = plan();
		expect(p.members.map((m) => [m.key, m.existingId, m.batchId])).toEqual([
			[TARA, null, 'batch-evening'],
			[VEER, null, 'batch-evening'],
			[KAVYA, null, 'batch-morning']
		]);
	});

	it('bills a paid month at the price when the receipts match it', () => {
		const tara = plan().plans.find((x) => x.memberKey === TARA)!;
		expect(tara.months).toEqual([
			{
				key: `month:${TARA}:2026-04`,
				month: '2026-04',
				from: '2026-04-10',
				amountPaise: 100000,
				pricePaise: 100000
			}
		]);
	});

	it('asks when the receipts differ from the price, and leaves the month out until answered', () => {
		const p = plan();
		expect(p.issues.find((i) => i.key === `month:${TARA}:2026-05`)).toMatchObject({
			code: 'amount_differs',
			name: 'Tara Singh',
			receiptPaise: 150000,
			pricePaise: 100000,
			choices: ['receipt', 'price', 'skip'],
			decided: null
		});
		// Without May the plan stops after April.
		expect(p.plans.find((x) => x.memberKey === TARA)).toMatchObject({ endsOn: '2026-05-10' });
	});

	it('runs paid months together until a Break', () => {
		const tara = plan([{ key: `month:${TARA}:2026-05`, choice: 'price' }]).plans.filter(
			(x) => x.memberKey === TARA
		);
		expect(tara).toEqual([
			{
				key: `plan:${TARA}:2026-04-10`,
				memberKey: TARA,
				packageId: 'junior',
				anchor: '2026-04-10',
				months: [
					expect.objectContaining({ month: '2026-04', amountPaise: 100000 }),
					expect.objectContaining({ month: '2026-05', from: '2026-05-10', amountPaise: 100000 })
				],
				endsOn: '2026-06-10'
			}
		]);
	});

	it('never turns a Paid flag into a payment: without a receipt it is owed or left out', () => {
		const p = plan();
		expect(p.issues.find((i) => i.key === `month:${VEER}:2026-05`)).toMatchObject({
			code: 'paid_no_receipt',
			choices: ['owed', 'skip']
		});
		expect(p.plans.find((x) => x.memberKey === VEER)).toBeUndefined();
		expect(p.receipts.filter((r) => r.memberKey === VEER)).toEqual([]);

		const owed = plan([{ key: `month:${VEER}:2026-05`, choice: 'owed' }]);
		// The blank month after it is unknown, so the plan keeps running.
		expect(owed.plans.find((x) => x.memberKey === VEER)).toMatchObject({
			anchor: '2026-05-03',
			endsOn: null,
			months: [expect.objectContaining({ amountPaise: 100000 })]
		});
	});

	it('marks people whose last flag is LEFT', () => {
		expect(plan().leavers).toEqual([KAVYA]);
	});

	it('matches receipts to members by exact name only', () => {
		expect(plan().receipts.map((r) => [r.key, r.memberKey])).toEqual([
			['receipt:2026-04-10:TARA SINGH#1', TARA],
			['receipt:2026-05-11:TARA SINGH#1', TARA],
			['receipt:2026-05-11:TARA SINGH#2', TARA]
		]);
	});

	it('asks about a name it cannot place, suggesting likely spellings', () => {
		const data = readLedger(syntheticLedger());
		data.receipts[0] = { ...data.receipts[0], name: 'Tara Sing', nameKey: 'TARA SING' };
		const p = planImport(data, existing(), [], settings);
		expect(p.issues.find((i) => i.key === 'name:TARA SING')).toMatchObject({
			code: 'unknown_name',
			candidates: [{ target: TARA, name: 'Tara Singh' }],
			choices: ['member', 'skip']
		});
		expect(p.receipts).toHaveLength(2);

		const answered = planImport(
			data,
			existing(),
			[{ key: 'name:TARA SING', choice: 'member', target: TARA }],
			settings
		);
		expect(answered.receipts).toHaveLength(3);
	});

	it('asks before adding someone who may already be in the app', () => {
		const inApp = {
			members: [
				{ id: 'm1', fullName: 'Kavya Rao', phone: '+919800000000', category: 'senior' as const }
			]
		};
		const p = plan([], inApp);
		expect(p.issues.find((i) => i.key === `existing:${KAVYA}`)).toMatchObject({
			code: 'maybe_existing',
			candidates: [{ target: 'id:m1', name: 'Kavya Rao' }]
		});
		expect(p.members.map((m) => m.key)).not.toContain(KAVYA);

		expect(
			plan([{ key: `existing:${KAVYA}`, choice: 'member', target: 'id:m1' }], inApp).members.find(
				(m) => m.key === KAVYA
			)
		).toMatchObject({ existingId: 'm1' });
		expect(
			plan([{ key: `existing:${KAVYA}`, choice: 'new' }], inApp).members.find(
				(m) => m.key === KAVYA
			)
		).toMatchObject({ existingId: null });
	});

	it('takes the same person with the same name and number without asking', () => {
		const inApp = {
			members: [
				{ id: 'm1', fullName: 'KAVYA RAO', phone: '+919833333333', category: 'senior' as const }
			]
		};
		const p = plan([], inApp);
		expect(p.members.find((m) => m.key === KAVYA)).toMatchObject({ existingId: 'm1' });
		expect(p.issues.some((i) => i.code === 'maybe_existing')).toBe(false);
	});

	it('recognises people an earlier import already added', () => {
		const p = plan([], { linked: new Map([[TARA, 'm9']]) });
		expect(p.members.find((m) => m.key === TARA)).toMatchObject({ existingId: 'm9' });
	});

	it('lists rows it could not read as problems to fix in Excel', () => {
		expect(
			plan()
				.issues.filter((i) => i.key.startsWith('problem:'))
				.map((i) => i.code)
		).toEqual(
			expect.arrayContaining(['missing_date', 'bad_amount', 'unknown_method', 'duplicate_name'])
		);
	});

	it('ignores a decision that is not one of the offered choices', () => {
		const p = plan([{ key: `month:${VEER}:2026-05`, choice: 'receipt' }]);
		expect(p.issues.find((i) => i.key === `month:${VEER}:2026-05`)?.decided).toBeNull();
	});
});
