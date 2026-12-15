import { describe, expect, it } from 'vitest';
import { imagePdf, upiLink } from './pdf';

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

describe('image PDF', () => {
	// The smallest JPEG markers are enough: the PDF only wraps the bytes.
	const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

	it('wraps a page image in a valid A4 PDF with a correct cross-reference table', () => {
		const pdf = imagePdf([{ jpeg, width: 1240, height: 1754 }], 'HYF/2026-27/0001');
		const body = text(pdf);
		expect(body.startsWith('%PDF-1.4')).toBe(true);
		expect(body.trimEnd().endsWith('%%EOF')).toBe(true);
		expect(body).toContain('/MediaBox [0 0 595.28 841.89]');
		expect(body).toContain('/Width 1240 /Height 1754');
		expect(body).toContain('/Title (HYF/2026-27/0001)');

		// Every xref offset must point at the start of its object.
		const xrefAt = Number(/startxref\s+(\d+)/.exec(body)![1]);
		const offsets = body
			.slice(xrefAt)
			.split('\n')
			.filter((l) => / 00000 n $/.test(l))
			.map((l) => Number(l.slice(0, 10)));
		expect(offsets).toHaveLength(6);
		offsets.forEach((offset, i) =>
			expect(body.slice(offset)).toMatch(new RegExp(`^${i + 1} 0 obj`))
		);
	});

	it('fits each image to its own A4 orientation', () => {
		const body = text(
			imagePdf(
				[
					{ jpeg, width: 1240, height: 1754 },
					{ jpeg, width: 1754, height: 1240 }
				],
				'Report'
			)
		);
		expect(body).toContain('/MediaBox [0 0 595.28 841.89]');
		expect(body).toContain('/MediaBox [0 0 841.89 595.28]');
		expect(body).toContain('q 841.89 0 0 595.28 0 0 cm /Im0 Do Q');
	});

	it('escapes brackets in the title', () => {
		expect(text(imagePdf([{ jpeg, width: 1, height: 1 }], 'a(b)\\c'))).toContain(
			'/Title (a\\(b\\)\\\\c)'
		);
	});
});

describe('UPI link', () => {
	it('names the studio and prefills the amount and bill number', () => {
		expect(
			upiLink({
				upiId: 'studio@okbank',
				payee: 'Heeradhan YogFit',
				amountPaise: 7050,
				note: 'HYF/B/2026-27/0007'
			})
		).toBe(
			'upi://pay?pa=studio%40okbank&pn=Heeradhan%20YogFit&am=70.50&cu=INR&tn=HYF%2FB%2F2026-27%2F0007'
		);
	});
});
