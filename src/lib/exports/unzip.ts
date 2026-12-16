import { crc32 } from './zip';

/** Only the single-disk, UTF-8 STORE format emitted by zip(). Never extract to disk. */
export function unzip(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
	const u16 = (i: number) => view.getUint16(i, true);
	const u32 = (i: number) => view.getUint32(i, true);
	const decoder = new TextDecoder('utf-8', { fatal: true });
	const files = new Map<string, Uint8Array>();
	const end = bytes.length - 22;
	if (
		end < 0 ||
		u32(end) !== 0x06054b50 ||
		u32(end + 4) ||
		u16(end + 8) !== u16(end + 10) ||
		u16(end + 20)
	)
		throw Error('Invalid ZIP directory');
	const directory = u32(end + 16);
	let local = 0,
		central = directory;
	if (directory + u32(end + 12) !== end) throw Error('Invalid ZIP size');
	for (let i = 0; i < u16(end + 10); i++) {
		if (
			central + 46 > end ||
			local + 30 > directory ||
			u32(central) !== 0x02014b50 ||
			u32(local) !== 0x04034b50 ||
			u32(central + 42) !== local ||
			u16(local + 6) !== 0x800 ||
			u16(local + 8) !== 0 ||
			u16(local + 28) ||
			u16(central + 32)
		)
			throw Error('Unsupported ZIP entry');
		const length = u16(local + 26),
			size = u32(local + 18);
		const start = local + 30 + length;
		if (
			start + size > directory ||
			central + 46 + length > end ||
			size !== u32(local + 22) ||
			!bytes.subarray(local + 4, local + 30).every((v, j) => v === bytes[central + 6 + j])
		)
			throw Error('Invalid ZIP entry');
		const name = decoder.decode(bytes.subarray(local + 30, start));
		const data = bytes.subarray(start, start + size);
		if (
			files.has(name) ||
			name !== decoder.decode(bytes.subarray(central + 46, central + 46 + length)) ||
			crc32(data) !== u32(local + 14)
		)
			throw Error('Duplicate or corrupt ZIP entry');
		files.set(name, data);
		local = start + size;
		central += 46 + length;
	}
	if (local !== directory || central !== end) throw Error('Incomplete ZIP');
	return files;
}
