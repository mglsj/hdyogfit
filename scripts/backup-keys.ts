import { realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateBackupKeys } from '../src/lib/server/backup/crypto';

const path = process.argv[2];
if (!path) throw Error('Usage: bun scripts/backup-keys.ts <private.jwk>');
const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const target = resolve(realpathSync(dirname(resolve(path))), basename(resolve(path)));
const rel = relative(root, target);
if (!isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel))
	throw Error('Keep the private key outside the repository');
const pair = await generateBackupKeys();
writeFileSync(target, JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)), {
	flag: 'wx',
	mode: 0o600
});
console.log(JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey)));
