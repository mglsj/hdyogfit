import { readFileSync } from 'node:fs';
import { count, getTableColumns, sql } from 'drizzle-orm';
import { openBackup } from '../src/lib/server/backup';
import { checks, verifyChecks } from '../src/lib/server/backup/checks';
import { tables } from '../src/lib/server/backup/tables';
import { createDatabase, type Db } from '../src/lib/server/db/client';
import { useLocalDatabase } from './local-db';
import { apikey, ledgerAccount } from '../src/lib/server/db/schema';
import { CORE_ACCOUNTS } from '../src/lib/server/services/ledger';
import { runMigrations } from './migrate';

async function requireEmpty(db: Db) {
	const existing = await db
		.select({ name: sql<string>`tablename` })
		.from(sql`pg_catalog.pg_tables`)
		.where(sql`schemaname = 'public'`);
	const names = new Set(existing.map((row) => row.name));
	for (const { name, table } of tables) {
		if (names.has(name) && (await db.select().from(table).limit(1)).length)
			throw Error('Target is not empty: ' + name);
	}
	return names;
}

export async function restore(
	bytes: Uint8Array,
	key: JsonWebKey,
	url: string,
	report: (line: string) => void = console.log
) {
	const { manifest, files } = await openBackup(bytes, key);
	report('PASS decryption and all table checksums');
	await useLocalDatabase(url);
	const database = createDatabase(url);
	const before = await requireEmpty(database.db);
	await runMigrations(url);
	await database.transaction(async (db) => {
		await db.execute(
			sql`lock table ${sql.join(
				tables.map(({ table }) => sql`${table}`),
				sql`, `
			)} in access exclusive mode`
		);
		// Migration 0002 seeds fresh UUIDs. Replace only those defaults, never existing accounts.
		if (!before.has('ledger_account')) {
			const seeded = await db.select().from(ledgerAccount);
			if (
				seeded.length !== CORE_ACCOUNTS.length ||
				!CORE_ACCOUNTS.every((a) =>
					seeded.some(
						(b) =>
							b.code === a.code &&
							b.kind === a.kind &&
							b.nameEn === a.nameEn &&
							b.nameHi === a.nameHi &&
							b.active &&
							!b.ownerUserId
					)
				)
			)
				throw Error('Unexpected ledger accounts');
			await db.delete(ledgerAccount);
		}
		await requireEmpty(db);
		const decoder = new TextDecoder('utf-8', { fatal: true });
		for (const { table, name } of tables) {
			const text = decoder.decode(files.get(name + '.jsonl'));
			const lines = text.length ? text.trimEnd().split('\n') : [];
			const columns = Object.entries(getTableColumns(table));
			if (lines.length !== manifest.tables[name].count) throw Error('File count mismatch: ' + name);
			for (let i = 0; i < lines.length; i += 250) {
				const rows = lines.slice(i, i + 250).map((line) => {
					const row = JSON.parse(line) as Record<string, unknown>;
					for (const [field, column] of columns) {
						if (!Object.hasOwn(row, field)) throw Error('Missing field in ' + name);
						if (column.dataType === 'date' && row[field] !== null)
							row[field] = new Date(String(row[field]));
					}
					return row;
				});
				await db.insert(table).values(rows);
			}
		}
		// UUID/text keys have no serial sequences. document_sequence is itself a restored table.
		for (const { name, table } of tables) {
			const [row] = await db.select({ total: count() }).from(table);
			if (row.total !== manifest.tables[name].count)
				throw Error('Restored count mismatch: ' + name);
			report(`PASS ${name} (${row.total} rows)`);
		}
		const actual = await checks(db);
		verifyChecks(manifest.checks, actual);
		report(`PASS balanced journals and due/credit for ${actual.payers.length} payers`);
		// A key switched off or removed since the backup must not come back to life with it.
		await db.update(apikey).set({ enabled: false });
		report('PASS every API key is switched off');
	});
	report('PASS verified restore committed');
}

if (import.meta.main) {
	try {
		const [file, k, key, i, url, ...extra] = process.argv.slice(2);
		if (!file || k !== '--key' || !key || i !== '--into' || !url || extra.length)
			throw Error(
				'Usage: bun scripts/restore.ts <file.hyfbak> --key <private.jwk> --into <DATABASE_URL>'
			);
		await restore(readFileSync(file), JSON.parse(readFileSync(key, 'utf8')), url);
	} catch (error) {
		console.error('FAIL', error instanceof Error ? error.message.split('\n')[0] : 'Restore failed');
		process.exitCode = 1;
	}
}
