import { describe, expect, it } from 'vitest';
import {
	ageOn,
	categoryReviewDue,
	daysUntilBirthday,
	memberIssues,
	missingDetails,
	normalizePhone,
	onlyOneWithPhone,
	recordChecks,
	type MemberDraft
} from './members';

const senior: MemberDraft = {
	fullName: 'Asha Verma',
	phone: '98765 43210',
	joiningDate: '2026-04-01',
	category: 'senior',
	defaultBatchId: 'morning',
	guardians: []
};

describe('memberIssues', () => {
	it('accepts a senior with the required details', () => {
		expect(memberIssues(senior)).toEqual([]);
	});

	it('reports each missing required detail by field', () => {
		const issues = memberIssues({ ...senior, fullName: '  ', phone: '12', defaultBatchId: '' });
		expect(issues.map((i) => i.field).sort()).toEqual(['defaultBatchId', 'fullName', 'phone']);
	});

	it('lets a member be saved without a mobile number', () => {
		expect(memberIssues({ ...senior, phone: '' })).toEqual([]);
		expect(memberIssues({ ...senior, phone: null })).toEqual([]);
	});

	it('requires a guardian for a junior', () => {
		const junior: MemberDraft = { ...senior, category: 'junior', phone: null };
		expect(memberIssues(junior)).toEqual([{ field: 'guardians', code: 'guardian_required' }]);
	});

	it('accepts a junior whose guardian is another member or has a name and phone', () => {
		const viaMember: MemberDraft = {
			...senior,
			category: 'junior',
			phone: null,
			guardians: [{ guardianMemberId: 'm-parent', relation: 'mother' }]
		};
		const viaContact: MemberDraft = {
			...senior,
			category: 'junior',
			phone: null,
			guardians: [{ name: 'Ravi Verma', phone: '+91 98765 00000', relation: 'father' }]
		};
		expect(memberIssues(viaMember)).toEqual([]);
		expect(memberIssues(viaContact)).toEqual([]);
	});

	it('rejects a guardian with neither a linked member nor contact details', () => {
		const junior: MemberDraft = {
			...senior,
			category: 'junior',
			phone: null,
			guardians: [{ name: 'Ravi' }]
		};
		expect(memberIssues(junior)).toEqual([{ field: 'guardians', code: 'guardian_incomplete' }]);
	});

	it('lets an adult have contacts: a member, or just a number, but never only a name', () => {
		const withContact = (contact: MemberDraft['guardians'][number]) =>
			memberIssues({ ...senior, guardians: [contact] });
		expect(withContact({ guardianMemberId: 'm-spouse' })).toEqual([]);
		expect(withContact({ phone: '9876500000' })).toEqual([]);
		expect(withContact({ name: 'Ravi' })).toEqual([
			{ field: 'guardians', code: 'contact_incomplete' }
		]);
	});
});

describe('missingDetails', () => {
	const blank = {
		phone: null,
		email: null,
		dateOfBirth: null,
		gender: null,
		address: ' ',
		guardians: []
	};

	it('names everything an adult has not given', () => {
		expect(missingDetails({ ...blank, category: 'senior' })).toEqual([
			'phone',
			'email',
			'emergency',
			'dateOfBirth',
			'gender',
			'address'
		]);
	});

	it('asks for the name of an adult’s emergency contact when there is only a number', () => {
		const adult = { ...blank, category: 'senior' as const };
		const missing = (name: string | null) =>
			missingDetails({ ...adult, guardians: [{ name, phone: '9111111111', email: null }] });
		expect(missing(null)).toContain('emergencyName');
		expect(missing('Ravi')).not.toContain('emergencyName');
		expect(missing('Ravi')).not.toContain('emergency');
	});

	it('looks to any of a kid’s guardians for the phone and email', () => {
		const kid = {
			...blank,
			category: 'junior' as const,
			dateOfBirth: '2015-01-01',
			gender: 'male'
		};
		const father = { name: 'Ravi', phone: '9111111111', email: null };
		const mother = { name: 'Asha', phone: null, email: 'asha@example.com' };
		expect(missingDetails({ ...kid, guardians: [father] })).toEqual(['email', 'address']);
		expect(missingDetails({ ...kid, guardians: [father, mother] })).toEqual(['address']);
	});
});

describe('normalizePhone', () => {
	it('stores Indian mobile numbers as just the ten digits', () => {
		expect(normalizePhone('98765 43210')).toBe('9876543210');
		expect(normalizePhone('+91-98765-43210')).toBe('9876543210');
		expect(normalizePhone('09876543210')).toBe('9876543210');
	});

	it('rejects numbers that are not ten-digit mobiles', () => {
		expect(normalizePhone('12345')).toBeNull();
	});
});

describe('onlyOneWithPhone', () => {
	it('finds the person with a number, but never guesses when it is shared', () => {
		const asha = { name: 'Asha', phone: '+919111111111' };
		const others = [
			{ name: 'Ravi', phone: '9222222222' },
			{ name: 'Uma', phone: '9222222222' },
			{ name: 'Nobody', phone: null }
		];
		expect(onlyOneWithPhone([asha, ...others], '91111 11111')).toBe(asha);
		expect(onlyOneWithPhone([asha, ...others], '9222222222')).toBeUndefined();
		expect(onlyOneWithPhone([asha, ...others], '92')).toBeUndefined();
	});
});

describe('category review', () => {
	it('computes age on a date, before and after the birthday', () => {
		expect(ageOn('2011-06-15', '2026-06-14')).toBe(14);
		expect(ageOn('2011-06-15', '2026-06-15')).toBe(15);
	});

	it('suggests reviewing juniors aged 15 or 16, never changing category itself', () => {
		expect(categoryReviewDue({ category: 'junior', dateOfBirth: '2011-06-15' }, '2026-06-15')).toBe(
			true
		);
		expect(categoryReviewDue({ category: 'junior', dateOfBirth: '2011-06-15' }, '2026-06-14')).toBe(
			false
		);
		expect(categoryReviewDue({ category: 'junior', dateOfBirth: '2008-01-01' }, '2026-06-15')).toBe(
			false
		);
		expect(categoryReviewDue({ category: 'senior', dateOfBirth: '2011-06-15' }, '2026-06-15')).toBe(
			false
		);
		expect(categoryReviewDue({ category: 'junior', dateOfBirth: null }, '2026-06-15')).toBe(false);
	});
});

describe('daysUntilBirthday', () => {
	it('is zero on the birthday and counts forward otherwise', () => {
		expect(daysUntilBirthday('1990-06-15', '2026-06-15')).toBe(0);
		expect(daysUntilBirthday('1990-06-15', '2026-06-10')).toBe(5);
	});

	it('wraps into next year once this year’s birthday has passed', () => {
		expect(daysUntilBirthday('1990-01-02', '2026-12-30')).toBe(3);
	});

	it('celebrates 29 February birthdays on 28 February in other years', () => {
		expect(daysUntilBirthday('2000-02-29', '2027-02-28')).toBe(0);
		expect(daysUntilBirthday('2000-02-29', '2028-02-29')).toBe(0);
	});
});

describe('recordChecks', () => {
	const today = '2026-12-22';
	const person = (id: string, extra: object = {}) => ({
		id,
		fullName: `Person ${id}`,
		category: 'senior' as const,
		phone: null,
		joiningDate: '2026-04-01',
		dateOfBirth: null,
		guardians: [],
		...extra
	});
	const contact = (name: string | null, phone: string | null, memberId: string | null = null) => ({
		memberId,
		name,
		phone
	});
	const checks = (...people: ReturnType<typeof person>[]) =>
		Object.fromEntries(recordChecks(people, today));

	it('says nothing about records that look right', () => {
		expect(
			checks(
				person('a', { dateOfBirth: '1984-03-04', phone: '9876543210' }),
				person('b', {
					category: 'junior',
					dateOfBirth: '2015-01-01',
					guardians: [contact('Person a', '9876543210', 'a'), contact('Ravi Rao', '9333333333')]
				})
			)
		).toEqual({});
	});

	it.each(['2071-07-01', '2026-12-23', '2026-04-01', '1901-01-01'])(
		'questions a birth date of %s',
		(dateOfBirth) => {
			expect(checks(person('a', { dateOfBirth }))).toEqual({
				a: [{ code: 'birth_date', date: dateOfBirth }]
			});
		}
	);

	it('questions an age that does not fit Kids or Adults', () => {
		const kid = { category: 'junior' };
		expect(
			checks(
				person('a', { dateOfBirth: '2023-06-26' }),
				person('b', { dateOfBirth: '2011-12-22' }),
				person('c', { ...kid, dateOfBirth: '2009-12-22' }),
				person('d', { ...kid, dateOfBirth: '2009-12-23' })
			)
		).toEqual({ a: [{ code: 'adult_age', age: 3 }], c: [{ code: 'kid_age', age: 17 }] });
	});

	it('asks about two people with one name, unless their birth dates differ', () => {
		const twice = { code: 'same_name' };
		expect(
			checks(person('a', { fullName: 'Asha  Verma' }), person('b', { fullName: 'asha verma ' }))
		).toEqual({ a: [twice], b: [twice] });
		expect(
			checks(
				person('a', { fullName: 'Asha Verma', dateOfBirth: '1984-03-04' }),
				person('b', { fullName: 'Asha Verma', dateOfBirth: '1990-03-04' })
			)
		).toEqual({});
	});

	it('spots a contact who is the member, is there twice, or has another name elsewhere', () => {
		expect(
			checks(
				person('a', { phone: '9876543210', guardians: [contact(null, '9876543210')] }),
				person('b', {
					guardians: [contact('Ravi Rao', '9333333333'), contact('Ravi', '9333333333')]
				}),
				person('c', { guardians: [contact('Mohan', '9444444444')] }),
				person('d', { guardians: [contact('Sohan', '9444444444')] })
			)
		).toEqual({
			a: [{ code: 'own_number', name: undefined }],
			b: [
				{ code: 'other_name', name: 'Ravi Rao', other: 'Ravi' },
				{ code: 'same_contact', name: 'Ravi' },
				{ code: 'other_name', name: 'Ravi', other: 'Ravi Rao' }
			],
			c: [{ code: 'other_name', name: 'Mohan', other: 'Sohan' }],
			d: [{ code: 'other_name', name: 'Sohan', other: 'Mohan' }]
		});
	});

	it('suggests linking a contact who is a member', () => {
		const uma = person('a', { fullName: 'Uma Rao', phone: '9876543210' });
		const kid = (...guardians: object[]) => person('k', { category: 'junior', guardians });
		expect(checks(uma, kid(contact('Uma', '9876543210')))).toEqual({
			k: [{ code: 'is_member', name: 'Uma', other: 'Uma Rao' }]
		});
		expect(checks(uma, kid(contact(null, '9876543210')))).toEqual({
			k: [{ code: 'is_member', name: undefined, other: 'Uma Rao' }]
		});
		// Her husband gave her number; or they are already linked; or two members share it.
		expect(checks(uma, kid(contact('Mohan Rao', '9876543210')))).toEqual({});
		expect(checks(uma, kid(contact('Uma Rao', '9876543210', 'a')))).toEqual({});
		expect(
			checks(uma, person('b', { phone: '9876543210' }), kid(contact('Uma', '9876543210')))
		).toEqual({});
	});
});
