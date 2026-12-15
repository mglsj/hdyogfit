import { expect, it } from 'vitest';
import { zip } from './zip';

it('stores UTF-8 names and checksums in both headers and indexes each file', () => {
	const encoder = new TextEncoder();
	const files = [
		{ name: 'रिपोर्ट.xml', data: encoder.encode('hello') },
		{ name: 'empty', data: new Uint8Array() }
	];
	const bytes = zip(files);
	const view = new DataView(bytes.buffer);
	const u16 = (at: number) => view.getUint16(at, true);
	const u32 = (at: number) => view.getUint32(at, true);
	const end = bytes.length - 22;
	expect(u32(end)).toBe(0x06054b50);
	expect([u16(end + 8), u16(end + 10), u16(end + 20)]).toEqual([2, 2, 0]);
	let central = u32(end + 16);
	expect(central + u32(end + 12)).toBe(end);
	let local = 0;
	files.forEach(({ name, data }, i) => {
		const encoded = encoder.encode(name);
		expect(u32(local)).toBe(0x04034b50);
		expect(u32(central)).toBe(0x02014b50);
		expect(u32(central + 42)).toBe(local);
		for (const start of [local, central + 2]) {
			expect(u16(start + 6)).toBe(0x800);
			expect(u16(start + 8)).toBe(0);
			expect(u32(start + 14)).toBe(i === 0 ? 0x3610a686 : 0);
			expect([u32(start + 18), u32(start + 22)]).toEqual([data.length, data.length]);
			expect(u16(start + 26)).toBe(encoded.length);
		}
		for (const at of [local + 30, central + 46])
			expect(bytes.slice(at, at + encoded.length)).toEqual(encoded);
		local += 30 + encoded.length;
		expect(bytes.slice(local, local + data.length)).toEqual(data);
		local += data.length;
		central += 46 + encoded.length;
	});
	expect(local).toBe(u32(end + 16));
	expect(central).toBe(end);
});
