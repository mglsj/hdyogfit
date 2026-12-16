import { expect, it } from 'vitest';
import { zip } from '../../exports/zip';
import { generateBackupKeys, encrypt, decrypt } from './crypto';
import { readArchive } from './index';
import { verifyChecks } from './checks';
import { tables } from './tables';
import migrations from '../../../../drizzle/meta/_journal.json';

it('round trips a locked archive and authenticates every part of the file', async () => {
	const pair = await generateBackupKeys();
	const key = await crypto.subtle.exportKey('jwk', pair.privateKey);
	const plain = zip([{ name: 'test', data: new Uint8Array([1, 2, 3]) }]);
	const file = await encrypt(plain, await crypto.subtle.exportKey('jwk', pair.publicKey));
	expect(new TextDecoder().decode(file.slice(0, 7))).toBe('HYFBAK1');
	expect(await decrypt(file, key)).toEqual(plain);
	for (const index of [0, 7, 519, 531, file.length - 1]) {
		const changed = file.slice();
		changed[index] ^= 1;
		await expect(decrypt(changed, key)).rejects.toThrow();
	}
}, 30000);

const checks = { journalsBalanced: true, payers: [{ party: 'member:1', due: 500, credit: 0 }] };
it('rejects a missing payer, changed dues or credit, and unbalanced journals', () => {
	expect(() => verifyChecks(checks, checks)).not.toThrow();
	expect(() => verifyChecks(checks, { ...checks, payers: [] })).toThrow();
	for (const change of [{ due: 0 }, { credit: 1 }, { party: 'member:2' }]) {
		expect(() =>
			verifyChecks(checks, { ...checks, payers: [{ ...checks.payers[0], ...change }] })
		).toThrow();
	}
	expect(() => verifyChecks(checks, { ...checks, journalsBalanced: false })).toThrow();
});

it('verifies all tables even when a changed file has a valid ZIP CRC', async () => {
	const manifest = {
		version: 1,
		migration: migrations.entries.at(-1)?.tag,
		createdAt: new Date().toISOString(),
		checks,
		attachments: [],
		tables: Object.fromEntries(
			tables.map(({ name }) => [
				name,
				{ count: 0, sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }
			])
		)
	};
	const files = tables.map(({ name }) => ({ name: name + '.jsonl', data: new Uint8Array() }));
	files.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest)) });
	expect((await readArchive(zip(files))).manifest).toEqual(manifest);
	files[0].data = new Uint8Array([1]);
	await expect(readArchive(zip(files))).rejects.toThrow('Checksum');
	await expect(readArchive(zip(files.slice(1)))).rejects.toThrow('incomplete');
});
