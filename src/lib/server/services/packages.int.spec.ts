import { beforeEach, describe, expect, it } from 'vitest';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { listPackages, seedPackages, setPackagePrice } from './packages';
import { ForbiddenError, RuleError } from './errors';
import type { Actor } from '#lib/domain/permissions.ts';

const database = testDatabase();
let owner: Actor;

beforeEach(async () => {
	await resetDatabase(database);
	owner = await createUserWithRole(database, 'owner');
	await seedPackages(database.db, '2026-04-01');
});

describe('packages service', () => {
	it('starts with the five studio packages at the agreed prices', async () => {
		const packages = await listPackages(database.db, '2026-06-01');
		expect(packages.map((p) => [p.id, p.current?.perClassPaise, p.current?.monthlyPaise])).toEqual([
			['senior', 5000, 100000],
			['junior', 3000, 80000],
			['junior_siblings', 6000, 140000],
			['couple', 8000, 180000],
			['parent_child', 7000, 160000]
		]);
	});

	it('seeding twice changes nothing', async () => {
		await seedPackages(database.db, '2026-04-01');
		const packages = await listPackages(database.db, '2026-06-01');
		expect(packages).toHaveLength(5);
		expect(packages[0].history).toHaveLength(1);
	});

	it('schedules a new price from a future date without touching today’s price', async () => {
		await setPackagePrice(
			database,
			owner,
			{
				packageId: 'senior',
				effectiveFrom: '2027-04-01',
				perClassPaise: 6000,
				monthlyPaise: 120000
			},
			'2026-06-01'
		);
		const [today] = await listPackages(database.db, '2026-06-01');
		expect(today.current?.monthlyPaise).toBe(100000);
		expect(today.upcoming?.monthlyPaise).toBe(120000);
		const [later] = await listPackages(database.db, '2027-04-01');
		expect(later.current?.monthlyPaise).toBe(120000);
	});

	it('refuses to rewrite a price that already applied', async () => {
		await expect(
			setPackagePrice(
				database,
				owner,
				{ packageId: 'senior', effectiveFrom: '2026-05-01', perClassPaise: 1, monthlyPaise: 1 },
				'2026-06-01'
			)
		).rejects.toEqual(new RuleError('price_date_in_past', 'effectiveFrom'));
	});

	it('only owners may change prices', async () => {
		const instructor = await createUserWithRole(database, 'instructor');
		await expect(
			setPackagePrice(
				database,
				instructor,
				{ packageId: 'senior', effectiveFrom: '2027-04-01', perClassPaise: 1, monthlyPaise: 1 },
				'2026-06-01'
			)
		).rejects.toBeInstanceOf(ForbiddenError);
	});
});

describe('package prices: unknown package', () => {
	it('refuses a price for a package that does not exist', async () => {
		await expect(
			setPackagePrice(
				database,
				owner,
				{
					packageId: 'no_such_package',
					effectiveFrom: '2027-04-01',
					perClassPaise: 1,
					monthlyPaise: 1
				},
				'2026-06-01'
			)
		).rejects.toEqual(new RuleError('not_found'));
	});
});
