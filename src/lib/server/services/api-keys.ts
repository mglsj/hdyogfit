import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '#lib/domain/permissions.ts';
import type { Database, Db } from '../db/client';
import { apikey, userProfile } from '../db/schema';
import { loadActor } from './access';
import { audit } from './audit';
import { authorize, RuleError } from './errors';

/** What a key may do. Looking things up is always allowed; the rest is chosen for each key. */
export type KeyPowers = {
	/** Change things the way the app does, with all its rules. */
	change: boolean;
	/** Change the database directly, past the app's rules. */
	database: boolean;
};

type Permissions = Record<string, string[]>;

/** The parts of Better Auth's API key plugin used here (auth-options.ts). */
export type KeyStore = {
	createApiKey(input: {
		body: { name: string; userId: string; expiresIn?: number; permissions: Permissions };
	}): Promise<{ id: string; key: string }>;
	verifyApiKey(input: { body: { key: string } }): Promise<{
		valid: boolean;
		key: {
			id: string;
			name: string | null;
			referenceId: string;
			permissions?: Permissions | null;
		} | null;
		error?: { code?: unknown; details?: unknown } | null;
	}>;
};

/** A working key that has asked too much for now. */
export class KeyBusyError extends Error {
	constructor(readonly seconds: number) {
		super('key_busy');
	}
}

const toPermissions = (powers: KeyPowers): Permissions => ({
	studio: powers.change ? ['read', 'change'] : ['read'],
	...(powers.database ? { database: ['change'] } : {})
});

const toPowers = (permissions: Permissions | null | undefined): KeyPowers => ({
	change: permissions?.studio?.includes('change') ?? false,
	database: permissions?.database?.includes('change') ?? false
});

const DAY = 24 * 60 * 60;

/** Makes a key and returns its secret: the only time anyone can see it. */
export async function createKey(
	db: Db,
	keys: KeyStore,
	actor: Actor,
	input: KeyPowers & { name: string; days?: number | null }
) {
	authorize(actor, 'keys.manage');
	const name = input.name.trim();
	if (!name) throw new RuleError('name_required', 'name');
	if (name.length > 32) throw new RuleError('key_name_long', 'name');
	const { id, key } = await keys.createApiKey({
		body: {
			name,
			userId: actor.userId,
			...(input.days ? { expiresIn: input.days * DAY } : {}),
			permissions: toPermissions(input)
		}
	});
	try {
		await audit(db, actor, {
			action: 'key.create',
			entity: 'api_key',
			entityId: id,
			data: { name }
		});
	} catch (e) {
		// Better Auth saves the key by itself. One that isn't in the log must not stay.
		await db.delete(apikey).where(eq(apikey.id, id));
		throw e;
	}
	return { id, secret: key };
}

/** Everyone's keys, newest first. Never includes the secret, not even the scrambled copy. */
export async function listKeys(db: Db, actor: Actor) {
	authorize(actor, 'keys.manage');
	const rows = await db
		.select({
			id: apikey.id,
			name: apikey.name,
			/** How it begins, to tell two keys with one name apart. */
			start: apikey.start,
			madeBy: userProfile.displayName,
			enabled: apikey.enabled,
			permissions: apikey.permissions,
			createdAt: apikey.createdAt,
			lastUsedAt: apikey.lastRequest,
			expiresAt: apikey.expiresAt
		})
		.from(apikey)
		.leftJoin(userProfile, sql`${userProfile.userId}::text = ${apikey.referenceId}`)
		.where(or(isNull(apikey.expiresAt), gt(apikey.expiresAt, new Date())))
		.orderBy(desc(apikey.createdAt));
	return rows.map(({ permissions, ...row }) => ({
		...row,
		name: row.name ?? '',
		enabled: row.enabled !== false,
		...toPowers(permissions ? (JSON.parse(permissions) as Permissions) : null)
	}));
}

export async function setKeyOn(database: Database, actor: Actor, id: string, on: boolean) {
	authorize(actor, 'keys.manage');
	await database.transaction(async (tx) => {
		const [changed] = await tx
			.update(apikey)
			.set({ enabled: on, updatedAt: new Date() })
			.where(and(eq(apikey.id, id), eq(apikey.enabled, !on)))
			.returning({ name: apikey.name });
		if (!changed) return;
		await audit(tx, actor, {
			action: on ? 'key.on' : 'key.off',
			entity: 'api_key',
			entityId: id,
			data: { name: changed.name }
		});
	});
}

export async function removeKey(database: Database, actor: Actor, id: string) {
	authorize(actor, 'keys.manage');
	await database.transaction(async (tx) => {
		const [removed] = await tx
			.delete(apikey)
			.where(eq(apikey.id, id))
			.returning({ name: apikey.name });
		if (!removed) return;
		await audit(tx, actor, {
			action: 'key.remove',
			entity: 'api_key',
			entityId: id,
			data: { name: removed.name }
		});
	});
}

/**
 * Who a key acts for and what it may do, or null when it doesn't work. Its owner is looked up
 * each time, so a key stops the moment they are no longer a superadmin or are switched off.
 */
export async function actorForKey(db: Db, keys: KeyStore, secret: string) {
	const { valid, key, error } = await keys.verifyApiKey({ body: { key: secret } });
	if (error?.code === 'RATE_LIMITED') {
		const wait = (error.details as { tryAgainIn?: number } | undefined)?.tryAgainIn;
		throw new KeyBusyError(Math.max(1, Math.ceil((wait ?? 60_000) / 1000)));
	}
	if (!valid || !key) return null;
	const owner = await loadActor(db, key.referenceId);
	if (!owner?.superadmin) return null;
	const actor: Actor = { ...owner, via: { keyId: key.id, name: key.name ?? '' } };
	return { actor, powers: toPowers(key.permissions) };
}
