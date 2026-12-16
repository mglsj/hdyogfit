/**
 * Reads the cells of an .xlsx workbook in the browser (or Bun) with no dependencies: the ZIP's
 * central directory, deflate via DecompressionStream, shared strings and each sheet's cells.
 * Formulas are read as their last saved value. Styles and merges are ignored.
 */

export type CellValue = string | number | boolean;
export type SheetRow = { n: number; cells: Record<string, CellValue> };
export type Sheet = { name: string; rows: SheetRow[] };
export type Workbook = { sheets: Sheet[] };

async function inflate(data: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([data as BlobPart])
		.stream()
		.pipeThrough(new DecompressionStream('deflate-raw'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Every file in a ZIP archive, by name. */
export async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let end = bytes.length - 22;
	while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new Error('not_a_workbook');
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	const decoder = new TextDecoder();
	const files = new Map<string, Uint8Array>();
	for (let i = 0; i < count; i++) {
		if (view.getUint32(at, true) !== 0x02014b50) throw new Error('not_a_workbook');
		const method = view.getUint16(at + 10, true);
		const size = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const extra = view.getUint16(at + 30, true);
		const comment = view.getUint16(at + 32, true);
		const local = view.getUint32(at + 42, true);
		const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const data = bytes.subarray(start, start + size);
		if (method === 0) files.set(name, data);
		else if (method === 8) files.set(name, await inflate(data));
		else throw new Error('not_a_workbook');
		at += 46 + nameLength + extra + comment;
	}
	return files;
}

const entities: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const unescape = (s: string) =>
	s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
		e[0] === '#'
			? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
			: entities[e]
	);
const textOf = (xml: string) =>
	unescape([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));

/** Reads every sheet's non-empty cells, keyed by column letter. */
export async function readWorkbook(bytes: Uint8Array): Promise<Workbook> {
	const files = await unzip(bytes);
	const decoder = new TextDecoder();
	const read = (name: string) => {
		const file = files.get(name);
		return file ? decoder.decode(file) : '';
	};
	const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
		textOf(m[1])
	);
	const rels = read('xl/_rels/workbook.xml.rels');
	const targets = new Map(
		[...rels.matchAll(/<Relationship\s[^>]*>/g)].map((r) => [
			/Id="([^"]+)"/.exec(r[0])?.[1],
			/Target="([^"]+)"/.exec(r[0])?.[1]
		])
	);
	const sheets: Sheet[] = [];
	for (const s of read('xl/workbook.xml').matchAll(/<sheet\s[^>]*>/g)) {
		const name = unescape(/name="([^"]*)"/.exec(s[0])?.[1] ?? '');
		const target = targets.get(/r:id="([^"]+)"/.exec(s[0])?.[1]);
		if (!target) continue;
		const xml = read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
		const rows: SheetRow[] = [];
		for (const r of xml.matchAll(/<row\s[^>]*?r="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
			const cells: Record<string, CellValue> = {};
			for (const c of (r[2] ?? '').matchAll(
				/<c\s[^>]*?r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
			)) {
				const type = /\bt="(\w+)"/.exec(c[2])?.[1];
				const body = c[3] ?? '';
				const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
				let value: CellValue | undefined;
				if (type === 's') value = raw === undefined ? undefined : shared[+raw];
				else if (type === 'inlineStr') value = textOf(body);
				else if (type === 'str' || type === 'e')
					value = raw === undefined ? undefined : unescape(raw);
				else if (type === 'b') value = raw === '1';
				else if (raw !== undefined) value = Number(raw);
				if (value === undefined || (typeof value === 'string' && value.trim() === '')) continue;
				cells[c[1]] = value;
			}
			if (Object.keys(cells).length) rows.push({ n: +r[1], cells });
		}
		sheets.push({ name, rows });
	}
	return { sheets };
}

/** SHA-256 of the file, so the same workbook is recognised when it is uploaded again. */
export async function fingerprint(bytes: Uint8Array) {
	const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
