/**
 * A tiny PDF writer for documents drawn on a canvas in the phone: each page is one JPEG
 * image on an A4 page. Drawing with the browser keeps Hindi text and ₹ correct without
 * shipping fonts, and nothing leaves the device.
 */
export type PageImage = { jpeg: Uint8Array; width: number; height: number };

const A4 = { width: 595.28, height: 841.89 };

function escapeText(value: string) {
	return value.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');
}

export function imagePdf(pages: PageImage[], title: string): Uint8Array {
	const encoder = new TextEncoder();
	const chunks: Uint8Array[] = [];
	const offsets: number[] = [];
	let length = 0;
	const push = (part: string | Uint8Array) => {
		const bytes = typeof part === 'string' ? encoder.encode(part) : part;
		chunks.push(bytes);
		length += bytes.length;
	};
	const object = (n: number, ...parts: (string | Uint8Array)[]) => {
		offsets[n - 1] = length;
		push(`${n} 0 obj\n`);
		parts.forEach(push);
		push('\nendobj\n');
	};

	push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
	// 1 catalog, 2 pages, 3 info, then per page: page, image, contents.
	const pageIds = pages.map((_, i) => 4 + i * 3);
	object(1, '<< /Type /Catalog /Pages 2 0 R >>');
	object(
		2,
		`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`
	);
	object(3, `<< /Title (${escapeText(title)}) /Producer (Heeradhan YogFit) >>`);
	pages.forEach((page, i) => {
		const id = pageIds[i];
		const { width, height } =
			page.height > page.width ? A4 : { width: A4.height, height: A4.width };
		const draw = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
		object(
			id,
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] ` +
				`/Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`
		);
		object(
			id + 1,
			`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
				`/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
			page.jpeg,
			'\nendstream'
		);
		object(id + 2, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
	});

	const xref = length;
	const count = offsets.length + 1;
	push(`xref\n0 ${count}\n0000000000 65535 f \n`);
	push(offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join(''));
	push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

	const out = new Uint8Array(length);
	let at = 0;
	for (const c of chunks) {
		out.set(c, at);
		at += c.length;
	}
	return out;
}

/** A UPI payment link for the studio's QR code. Payment is still confirmed by hand. */
export function upiLink(p: { upiId: string; payee: string; amountPaise: number; note: string }) {
	const amount = (p.amountPaise / 100).toFixed(2);
	const q = (s: string) => encodeURIComponent(s);
	return `upi://pay?pa=${q(p.upiId)}&pn=${q(p.payee)}&am=${amount}&cu=INR&tn=${q(p.note)}`;
}
