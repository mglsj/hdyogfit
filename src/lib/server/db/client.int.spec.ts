import { beforeEach, describe, expect, it } from 'vitest';
import { family } from './schema';
import { resetDatabase, testDatabase } from '../testing/database';

const database = testDatabase();

beforeEach(() => resetDatabase(database));

describe('Database.transaction', () => {
	it('commits every statement when the work succeeds', async () => {
		await database.transaction(async (tx) => {
			await tx.insert(family).values({ name: 'Verma' });
			await tx.insert(family).values({ name: 'Shah' });
		});
		const rows = await database.db.select().from(family);
		expect(rows.map((r) => r.name).sort()).toEqual(['Shah', 'Verma']);
	});

	it('rolls back earlier statements when a later step fails', async () => {
		await expect(
			database.transaction(async (tx) => {
				await tx.insert(family).values({ name: 'Verma' });
				throw new Error('posting failed');
			})
		).rejects.toThrow('posting failed');
		expect(await database.db.select().from(family)).toEqual([]);
	});
});
