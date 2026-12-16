const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
	for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
	return value;
});

export function crc32(data: Uint8Array) {
	let crc = 0xffffffff;
	for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
	return (crc ^ 0xffffffff) >>> 0;
}

/** Store each file as-is. The directory at the end points back to its header. */
export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
	const encoder = new TextEncoder();
	let directory = 0;
	let directorySize = 0;
	const entries = files.map(({ name, data }) => {
		const bytes = encoder.encode(name);
		const offset = directory;
		directory += 30 + bytes.length + data.length;
		directorySize += 46 + bytes.length;
		if (bytes.length > 65535) throw new RangeError('ZIP file name too long');
		return { bytes, data, offset };
	});
	if (entries.length > 65535 || directory + directorySize > 0xffffffff)
		throw new RangeError('ZIP too large');
	const end = directory + directorySize;
	const out = new Uint8Array(end + 22);
	const view = new DataView(out.buffer);
	const u16 = (at: number, n: number) => view.setUint16(at, n, true);
	const u32 = (at: number, n: number) => view.setUint32(at, n, true);
	let central = directory;
	for (const { bytes, data, offset } of entries) {
		u32(offset, 0x04034b50);
		u16(offset + 4, 20);
		u16(offset + 6, 0x800); // UTF-8 file name
		u16(offset + 12, 33); // 1 Jan 1980, the first DOS date
		u32(offset + 14, crc32(data));
		u32(offset + 18, data.length);
		u32(offset + 22, data.length);
		u16(offset + 26, bytes.length);
		out.set(bytes, offset + 30);
		out.set(data, offset + 30 + bytes.length);

		u32(central, 0x02014b50);
		u16(central + 4, 20);
		// Version through extra field length are shared by both headers.
		out.set(out.subarray(offset + 4, offset + 30), central + 6);
		u32(central + 42, offset);
		out.set(bytes, central + 46);
		central += 46 + bytes.length;
	}
	u32(end, 0x06054b50);
	u16(end + 8, entries.length);
	u16(end + 10, entries.length);
	u32(end + 12, directorySize);
	u32(end + 16, directory);
	return out;
}
