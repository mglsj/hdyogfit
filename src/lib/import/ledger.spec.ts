import { describe, expect, it } from 'vitest';
import { readLedger, toDate, toMonth } from './ledger';
import { syntheticLedger } from './testing';

describe('reading dates and months', () => {
	it('reads Excel day numbers and written dates', () => {
		expect(toDate(46113)).toBe('2026-04-01');
		expect(toDate('5/8/2015')).toBe('2015-08-05');
		expect(toDate('05-08-15')).toBe('2015-08-05');
		expect(toDate('31/02/2026')).toBeNull();
		expect(toDate('N/a')).toBeNull();
	});

	it('reads fee months, choosing the year nearest the payment', () => {
		expect(toMonth(46113)).toBe('2026-04');
		expect(toMonth('Jun-26')).toBe('2026-06');
		expect(toMonth('December', '2027-01-05')).toBe('2026-12');
		expect(toMonth('January', '2026-12-28')).toBe('2027-01');
		expect(toMonth('Nonsense', '2026-12-28')).toBeNull();
	});
});

describe('readLedger', () => {
	const data = readLedger(syntheticLedger());

	it('reads juniors with their parents as guardians, siblings sharing a family', () => {
		const tara = data.members.find((m) => m.fullName === 'Tara Singh')!;
		expect(tara).toMatchObject({
			key: 'member:junior:TARA SINGH',
			category: 'junior',
			phone: '+919811111111',
			joiningDate: '2026-04-10',
			dateOfBirth: '2015-08-05',
			email: 'singh@example.test',
			familyKey: 'family:+919811111111',
			familyName: 'Singh',
			guardians: [
				{ name: 'Arjun Singh', phone: '+919811111111', relation: 'father' },
				{ name: 'Meena Singh', phone: '+919822222222', relation: 'mother' }
			]
		});
		const veer = data.members.find((m) => m.fullName === 'Veer Singh')!;
		expect(veer.familyKey).toBe(tara.familyKey);
		expect(veer.guardians).toHaveLength(1);
	});

	it('reads adults with their emergency number', () => {
		expect(data.members.find((m) => m.fullName === 'Kavya Rao')).toMatchObject({
			category: 'senior',
			phone: '+919833333333',
			emergencyPhone: '+919844444444',
			familyKey: null,
			guardians: []
		});
	});

	it('holds back a person whose name appears twice, and a child with no parent number', () => {
		expect(data.members.map((m) => m.fullName)).not.toContain('Twin Name');
		expect(data.problems).toEqual(
			expect.arrayContaining([
				{ ref: { sheet: 'Member List', row: 4 }, code: 'duplicate_name' },
				{ ref: { sheet: 'Member List', row: 5 }, code: 'duplicate_name' },
				{ ref: { sheet: 'Mem_Juniors', row: 5 }, code: 'missing_guardian' },
				{ ref: { sheet: 'Mem_Juniors', row: 5 }, code: 'missing_phone' }
			])
		);
	});

	it('reads each month’s fee flag and start day; blank stays unknown', () => {
		const tara = data.feeMonths.filter((f) => f.nameKey === 'TARA SINGH');
		expect(tara.map((f) => [f.month, f.date, f.status])).toEqual([
			['2026-04', '2026-04-10', 'paid'],
			['2026-05', '2026-05-10', 'paid'],
			['2026-06', null, 'break']
		]);
		const veer = data.feeMonths.filter((f) => f.nameKey === 'VEER SINGH');
		expect(veer.map((f) => f.status)).toEqual(['none', 'paid', 'unknown']);
		expect(data.feeMonths.find((f) => f.category === 'senior')).toMatchObject({ status: 'left' });
	});

	it('reads receipts with stable keys and reports the ones it cannot use', () => {
		expect(data.receipts.map((r) => [r.key, r.feeMonth, r.amountPaise, r.method])).toEqual([
			['receipt:2026-04-10:TARA SINGH:100000:cash#1', '2026-04', 100000, 'cash'],
			['receipt:2026-05-11:TARA SINGH:100000:upi#1', '2026-05', 100000, 'upi'],
			['receipt:2026-05-11:TARA SINGH:50000:upi#1', '2026-05', 50000, 'upi']
		]);
		expect(data.problems).toEqual(
			expect.arrayContaining([
				{ ref: { sheet: 'Receipts', row: 12 }, code: 'missing_date' },
				{ ref: { sheet: 'Receipts', row: 13 }, code: 'bad_amount' },
				{ ref: { sheet: 'Receipts', row: 14 }, code: 'unknown_method' }
			])
		);
	});

	it('keeps receipt keys when a corrected row appears above them', () => {
		const book = syntheticLedger();
		const receipts = book.sheets.find((s) => s.name === 'Receipts')!;
		// The empty-date row (12) is fixed to the same day and person as rows 10 and 11.
		const fixed = receipts.rows.find((r) => r.n === 12)!;
		fixed.cells = {
			...fixed.cells,
			C: receipts.rows.find((r) => r.n === 10)!.cells.C,
			F: 'Tara Singh',
			G: 700
		};
		receipts.rows.sort((a, b) => (a.n === 12 ? -1 : b.n === 12 ? 1 : a.n - b.n));
		const keys = readLedger(book).receipts.map((r) => r.key);
		expect(keys).toEqual(expect.arrayContaining(data.receipts.map((r) => r.key)));
		expect(keys).toContain('receipt:2026-05-11:TARA SINGH:70000:upi#1');
	});

	it('reads expenses and the monthly totals to match', () => {
		expect(data.expenses).toEqual([
			expect.objectContaining({
				key: 'expense:2026-04-30:HALL RENT:500000:bank#1',
				method: 'bank',
				amountPaise: 500000,
				month: '2026-04'
			})
		]);
		expect(data.months.map((m) => [m.month, m.cashPaise, m.upiPaise, m.expensePaise])).toEqual([
			['2026-04', 100000, 0, 500000],
			['2026-05', 0, 150000, 0]
		]);
	});

	it('reports missing sheets instead of guessing', () => {
		expect(readLedger({ sheets: [] }).problems.map((p) => p.ref.sheet)).toEqual([
			'Mem_Juniors',
			'Member List',
			'Fee_JNR',
			'Fee_SNR',
			'Receipts',
			'Payments',
			'Ledger'
		]);
	});
});
