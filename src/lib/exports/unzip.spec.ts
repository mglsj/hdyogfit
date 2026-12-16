import { it, expect } from 'vitest';
import { zip } from './zip';
import { unzip } from './unzip';

const entry = { name: 'नाम.jsonl', data: new TextEncoder().encode('नमस्ते') };
it('reads UTF-8 STORE entries, empty files and empty archives', () => {
	const files = unzip(zip([entry, { name: 'empty', data: new Uint8Array() }]));
	expect(files.get(entry.name)).toEqual(entry.data);
	expect(files.get('empty')).toHaveLength(0);
	expect(unzip(zip([])).size).toBe(0);
});
it('rejects duplicate names, corruption, unsupported compression and truncation', () => {
	expect(() => unzip(zip([entry, entry]))).toThrow();
	const bytes = zip([entry]);
	expect(() => unzip(bytes.slice(0, -1))).toThrow();
	bytes[8] = 8;
	expect(() => unzip(bytes)).toThrow();
	bytes[8] = 0;
	bytes[30 + new TextEncoder().encode(entry.name).length] ^= 1;
	expect(() => unzip(bytes)).toThrow();
});
