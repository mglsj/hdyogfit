import { sql } from 'drizzle-orm';
import migrations from '../../../../drizzle/meta/_journal.json';
import type { Database } from '../db/client';
import { zip } from '../../exports/zip';
import { unzip } from '../../exports/unzip';
import { encrypt, decrypt } from './crypto';
import { checks, type Checks } from './checks';
import { tables } from './tables';

const latest = migrations.entries.at(-1)!;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
type Manifest = {
	version: 1;
	createdAt: string;
	migration: string;
	tables: Record<string, { count: number; sha256: string }>;
	attachments: { name: string; sha256: string }[];
	checks: Checks;
};
async function sha256(data: Uint8Array) {
	const digest = await crypto.subtle.digest('SHA-256', data.slice());
	return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
}

/** One repeatable snapshot across the dump and all statement queries. */
export async function buildBackup(database: Database, publicJwk?: JsonWebKey) {
	if (!publicJwk) {
		const { BACKUP_PUBLIC_KEY } = await import('$app/env/private');
		if (!BACKUP_PUBLIC_KEY) throw Error('Backup public key is missing');
		publicJwk = JSON.parse(BACKUP_PUBLIC_KEY) as JsonWebKey;
	}
	const { files, createdAt } = await database.transaction(async (db) => {
		await db.execute(sql`set transaction isolation level repeatable read, read only`);
		const [migration] = await db
			.select({ stamp: sql<string>`max(created_at)` })
			.from(sql`drizzle.__drizzle_migrations`);
		if (Number(migration.stamp) !== latest.when)
			throw Error('Database migrations do not match this release');
		const createdAt = new Date().toISOString();
		const manifest: Manifest = {
			version: 1,
			createdAt,
			migration: latest.tag,
			tables: {},
			attachments: [],
			checks: await checks(db)
		};
		const files = [];
		for (const { name, table } of tables) {
			const rows = await db.select().from(table);
			const data = encoder.encode(rows.map((row) => JSON.stringify(row) + '\n').join(''));
			manifest.tables[name] = { count: rows.length, sha256: await sha256(data) };
			files.push({ name: name + '.jsonl', data });
		}
		files.push({ name: 'manifest.json', data: encoder.encode(JSON.stringify(manifest)) });
		return { files, createdAt };
	});
	const stamp = createdAt.slice(0, 16).replace('T', '-').replace(':', '');
	return {
		filename: `hdyogfit-backup-${stamp}.hyfbak`,
		bytes: await encrypt(zip(files), publicJwk)
	};
}

export async function readArchive(bytes: Uint8Array) {
	const files = unzip(bytes);
	const manifest = JSON.parse(decoder.decode(files.get('manifest.json'))) as Manifest;
	if (
		manifest.version !== 1 ||
		manifest.migration !== latest.tag ||
		!Array.isArray(manifest.attachments) ||
		manifest.attachments.length ||
		Object.keys(manifest.tables).length !== tables.length ||
		files.size !== tables.length + 1
	)
		throw Error('Unsupported or incomplete backup');
	for (const { name } of tables) {
		const data = files.get(name + '.jsonl');
		if (!data || (await sha256(data)) !== manifest.tables[name]?.sha256)
			throw Error('Checksum failed for ' + name);
	}
	return { manifest, files };
}

export async function openBackup(bytes: Uint8Array, privateJwk: JsonWebKey) {
	return readArchive(await decrypt(bytes, privateJwk));
}
