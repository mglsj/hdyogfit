import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { betterAuth } from 'better-auth/minimal';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '#lib/domain/permissions.ts';
import { apiKeyPlugin, CLOSED_AUTH_PATHS } from '../auth-options';
import * as schema from '../db/schema';
import { createUserWithRole, resetDatabase, testDatabase } from '../testing/database';
import { actorForKey, createKey, listKeys, removeKey, setKeyOn } from './api-keys';
import { ForbiddenError } from './errors';

const database = testDatabase();
const { db } = database;
const auth = betterAuth({
	baseURL: 'http://localhost:5173',
	secret: 'only-for-tests-only-for-tests-only-for-tests',
	disabledPaths: CLOSED_AUTH_PATHS,
	database: drizzleAdapter(db, { provider: 'pg', schema }),
	advanced: { database: { generateId: 'uuid' } },
	plugins: [apiKeyPlugin()]
});
const keys = auth.api;

let mira: Actor;
let owner: Actor;

beforeEach(async () => {
	await resetDatabase(database);
	mira = { ...(await createUserWithRole(database, 'owner', 'Mira')), superadmin: true };
	await db
		.update(schema.userProfile)
		.set({ superadmin: true })
		.where(eq(schema.userProfile.userId, mira.userId));
	owner = await createUserWithRole(database, 'owner');
});

const lookUp = { name: 'Laptop', change: false, database: false };

describe('API keys', () => {
	it('are only for a superadmin to make, see and switch off', async () => {
		const { id } = await createKey(db, keys, mira, lookUp);
		await expect(createKey(db, keys, owner, lookUp)).rejects.toThrow(ForbiddenError);
		await expect(listKeys(db, owner)).rejects.toThrow(ForbiddenError);
		await expect(setKeyOn(database, owner, id, false)).rejects.toThrow(ForbiddenError);
		await expect(removeKey(database, owner, id)).rejects.toThrow(ForbiddenError);
		// Nor can a key make another one.
		const used = await createKey(db, keys, mira, { ...lookUp, change: true, database: true });
		const claude = await actorForKey(db, keys, used.secret);
		await expect(createKey(db, keys, claude!.actor, lookUp)).rejects.toThrow(ForbiddenError);
	});

	it('work for the superadmin who made them, with the powers chosen for each', async () => {
		const plain = await createKey(db, keys, mira, lookUp);
		const strong = await createKey(db, keys, mira, {
			name: 'Repairs',
			change: true,
			database: true
		});
		expect(await actorForKey(db, keys, plain.secret)).toMatchObject({
			actor: { userId: mira.userId, superadmin: true, via: { keyId: plain.id, name: 'Laptop' } },
			powers: { change: false, database: false }
		});
		expect((await actorForKey(db, keys, strong.secret))?.powers).toEqual({
			change: true,
			database: true
		});
		expect(await actorForKey(db, keys, plain.secret + 'x')).toBeNull();
	});

	it('show their secret once and are stored scrambled', async () => {
		const { secret } = await createKey(db, keys, mira, { ...lookUp, days: 30 });
		expect(secret).toMatch(/^hdyog_/);
		const [listed] = await listKeys(db, mira);
		expect(listed).toMatchObject({ name: 'Laptop', enabled: true, change: false, database: false });
		expect(listed).toMatchObject({ madeBy: 'Mira', start: secret.slice(0, 10) });
		expect(listed.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
		expect(JSON.stringify(listed)).not.toContain(secret);
		const [stored] = await db.select().from(schema.apikey);
		expect(JSON.stringify(stored)).not.toContain(secret);
		expect(JSON.stringify(listed)).not.toContain(stored.key);
	});

	it('stop at once when switched off, removed, expired, or their maker is no longer a superadmin', async () => {
		const { id, secret } = await createKey(db, keys, mira, lookUp);
		await setKeyOn(database, mira, id, false);
		expect(await actorForKey(db, keys, secret)).toBeNull();
		await setKeyOn(database, mira, id, true);
		expect(await actorForKey(db, keys, secret)).not.toBeNull();

		const profile = eq(schema.userProfile.userId, mira.userId);
		await db.update(schema.userProfile).set({ superadmin: false }).where(profile);
		expect(await actorForKey(db, keys, secret)).toBeNull();
		await db.update(schema.userProfile).set({ superadmin: true }).where(profile);

		await db.update(schema.apikey).set({ expiresAt: new Date(Date.now() - 1000) });
		expect(await actorForKey(db, keys, secret)).toBeNull();

		const other = await createKey(db, keys, mira, lookUp);
		await removeKey(database, mira, other.id);
		expect(await actorForKey(db, keys, other.secret)).toBeNull();
	});

	it('write down who made, switched off and removed them', async () => {
		const { id } = await createKey(db, keys, mira, lookUp);
		await setKeyOn(database, mira, id, false);
		await setKeyOn(database, mira, id, false);
		await removeKey(database, mira, id);
		const events = await db.select().from(schema.auditEvent).orderBy(schema.auditEvent.createdAt);
		expect(events.map((e) => [e.action, (e.data as { name: string }).name])).toEqual([
			['key.create', 'Laptop'],
			['key.off', 'Laptop'],
			['key.remove', 'Laptop']
		]);
	});

	it('change only together with their line in the activity log', async () => {
		const { id } = await createKey(db, keys, mira, lookUp);
		// The log refuses someone who doesn't exist.
		const nobody = { ...mira, userId: crypto.randomUUID() };
		await expect(setKeyOn(database, nobody, id, false)).rejects.toThrow();
		await expect(removeKey(database, nobody, id)).rejects.toThrow();
		await expect(createKey(db, keys, nobody, lookUp)).rejects.toThrow();
		expect(await db.select().from(schema.apikey)).toMatchObject([{ id, enabled: true }]);
	});

	it('can’t be made through the sign-in service’s own web address', async () => {
		for (const path of CLOSED_AUTH_PATHS) {
			const response = await auth.handler(
				new Request(`http://localhost:5173/api/auth${path}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
					body: JSON.stringify({ name: 'Sneaky' })
				})
			);
			expect(response.status).toBe(404);
		}
	});
});
