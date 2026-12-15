import qrcode from 'qrcode-generator';
import { imagePdf } from './pdf';

/** Everything printed on a bill or receipt, already translated and formatted. */
export type DocumentModel = {
	heading: string;
	number: string;
	numberLabel: string;
	date: string;
	dateLabel: string;
	studio: { name: string; lines: string[] };
	toLabel: string;
	to: { name: string; lines: string[] };
	columns: [string, string];
	rows: { label: string; detail?: string; amount: string }[];
	totals: { label: string; amount: string; strong?: boolean }[];
	stamp?: { text: string; tone: 'paid' | 'due' | 'void' };
	notes: string[];
	qr?: { payload: string; caption: string };
	footer: string;
};

// A4 at 150 dots per inch.
export const PAGE = { width: 1240, height: 1754 };
const MARGIN = 96;
const FONT = '"Inter Variable", "Noto Sans Devanagari", "Nirmala UI", system-ui, sans-serif';
const INK = '#1c1917';
const MUTED = '#57534e';
const LINE = '#d6d3d1';
const TONES = { paid: '#15803d', due: '#b45309', void: '#b91c1c' };

function font(size: number, weight = 400) {
	return `${weight} ${size}px ${FONT}`;
}

/** Splits text into lines that fit a width. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
	const words = text.split(/\s+/);
	const lines: string[] = [];
	let line = '';
	for (const word of words) {
		const next = line ? `${line} ${word}` : word;
		if (ctx.measureText(next).width > width && line) {
			lines.push(line);
			line = word;
		} else {
			line = next;
		}
	}
	if (line) lines.push(line);
	return lines;
}

function drawQr(
	ctx: CanvasRenderingContext2D,
	payload: string,
	x: number,
	y: number,
	size: number
) {
	const code = qrcode(0, 'M');
	code.addData(payload);
	code.make();
	const count = code.getModuleCount();
	const cell = Math.floor(size / (count + 8));
	const offset = Math.floor((size - cell * count) / 2);
	ctx.fillStyle = '#fff';
	ctx.fillRect(x, y, size, size);
	ctx.fillStyle = '#000';
	for (let r = 0; r < count; r++) {
		for (let c = 0; c < count; c++) {
			if (code.isDark(r, c)) ctx.fillRect(x + offset + c * cell, y + offset + r * cell, cell, cell);
		}
	}
}

/** Draws the document on a canvas sized to one A4 page. */
export function drawDocument(canvas: HTMLCanvasElement, doc: DocumentModel) {
	canvas.width = PAGE.width;
	canvas.height = PAGE.height;
	const ctx = canvas.getContext('2d')!;
	const right = PAGE.width - MARGIN;
	const textWidth = PAGE.width - MARGIN * 2;
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, PAGE.width, PAGE.height);
	ctx.textBaseline = 'alphabetic';

	// Studio, and the document's name and number.
	let y = MARGIN + 40;
	ctx.fillStyle = INK;
	ctx.font = font(44, 700);
	ctx.fillText(doc.studio.name, MARGIN, y);
	ctx.textAlign = 'right';
	ctx.font = font(40, 700);
	ctx.fillText(doc.heading, right, y);
	ctx.textAlign = 'left';
	ctx.font = font(24);
	ctx.fillStyle = MUTED;
	let left = y + 12;
	for (const line of doc.studio.lines) {
		left += 34;
		ctx.fillText(line, MARGIN, left);
	}
	ctx.textAlign = 'right';
	ctx.fillStyle = INK;
	ctx.font = font(26);
	ctx.fillText(`${doc.numberLabel}: ${doc.number}`, right, y + 46);
	ctx.fillText(`${doc.dateLabel}: ${doc.date}`, right, y + 82);
	ctx.textAlign = 'left';
	y = Math.max(left, y + 82) + 48;

	ctx.strokeStyle = LINE;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(MARGIN, y);
	ctx.lineTo(right, y);
	ctx.stroke();

	// Who it is for.
	y += 52;
	ctx.fillStyle = MUTED;
	ctx.font = font(24, 600);
	ctx.fillText(doc.toLabel.toUpperCase(), MARGIN, y);
	y += 44;
	ctx.fillStyle = INK;
	ctx.font = font(34, 600);
	ctx.fillText(doc.to.name, MARGIN, y);
	ctx.font = font(26);
	ctx.fillStyle = MUTED;
	for (const line of doc.to.lines) {
		for (const part of wrap(ctx, line, textWidth)) {
			y += 38;
			ctx.fillText(part, MARGIN, y);
		}
	}

	// Lines.
	y += 64;
	ctx.fillStyle = '#f5f5f4';
	ctx.fillRect(MARGIN, y - 40, textWidth, 60);
	ctx.fillStyle = MUTED;
	ctx.font = font(24, 600);
	ctx.fillText(doc.columns[0], MARGIN + 20, y);
	ctx.textAlign = 'right';
	ctx.fillText(doc.columns[1], right - 20, y);
	ctx.textAlign = 'left';
	y += 20;
	for (const row of doc.rows) {
		y += 52;
		ctx.fillStyle = INK;
		ctx.font = font(28);
		const labelLines = wrap(ctx, row.label, textWidth - 300);
		ctx.fillText(labelLines[0], MARGIN + 20, y);
		ctx.textAlign = 'right';
		ctx.fillText(row.amount, right - 20, y);
		ctx.textAlign = 'left';
		for (const extra of labelLines.slice(1)) {
			y += 38;
			ctx.fillText(extra, MARGIN + 20, y);
		}
		if (row.detail) {
			y += 36;
			ctx.fillStyle = MUTED;
			ctx.font = font(23);
			ctx.fillText(row.detail, MARGIN + 20, y);
		}
		y += 22;
		ctx.strokeStyle = LINE;
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(MARGIN, y);
		ctx.lineTo(right, y);
		ctx.stroke();
	}

	// Totals.
	y += 20;
	for (const total of doc.totals) {
		y += 50;
		ctx.fillStyle = INK;
		ctx.font = font(total.strong ? 34 : 28, total.strong ? 700 : 400);
		ctx.textAlign = 'right';
		ctx.fillText(total.amount, right - 20, y);
		ctx.fillText(total.label, right - 300, y);
		ctx.textAlign = 'left';
	}

	// Paid / due / cancelled stamp.
	if (doc.stamp) {
		ctx.save();
		ctx.translate(MARGIN + 190, y - 40);
		ctx.rotate(-0.12);
		ctx.strokeStyle = TONES[doc.stamp.tone];
		ctx.fillStyle = TONES[doc.stamp.tone];
		ctx.lineWidth = 6;
		ctx.font = font(48, 800);
		const width = ctx.measureText(doc.stamp.text).width + 64;
		ctx.strokeRect(-width / 2, -52, width, 80);
		ctx.textAlign = 'center';
		ctx.fillText(doc.stamp.text, 0, 6);
		ctx.restore();
	}

	// Notes, then the QR (bills with money due), then the footer.
	y += 72;
	ctx.fillStyle = MUTED;
	ctx.font = font(24);
	for (const note of doc.notes) {
		for (const part of wrap(ctx, note, textWidth)) {
			ctx.fillText(part, MARGIN, y);
			y += 36;
		}
	}
	if (doc.qr) {
		const size = 320;
		const top = Math.min(Math.max(y + 16, 1100), PAGE.height - MARGIN - size - 110);
		drawQr(ctx, doc.qr.payload, MARGIN, top, size);
		ctx.fillStyle = INK;
		ctx.font = font(28, 600);
		const captionLines = wrap(ctx, doc.qr.caption, textWidth - size - 40);
		captionLines.forEach((line, i) => ctx.fillText(line, MARGIN + size + 40, top + 80 + i * 40));
	}
	ctx.fillStyle = MUTED;
	ctx.font = font(22);
	ctx.textAlign = 'center';
	ctx.fillText(doc.footer, PAGE.width / 2, PAGE.height - MARGIN + 20);
	ctx.textAlign = 'left';
}

/** Turns the drawn page into PDF bytes. */
export async function canvasToPdf(canvas: HTMLCanvasElement, title: string) {
	const blob = await new Promise<Blob>((resolve, reject) =>
		canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas'))), 'image/jpeg', 0.9)
	);
	const jpeg = new Uint8Array(await blob.arrayBuffer());
	return imagePdf([{ jpeg, width: canvas.width, height: canvas.height }], title);
}

/** Shares the PDF (WhatsApp and others) where the phone allows, otherwise downloads it. */
export async function shareOrDownload(bytes: Uint8Array, fileName: string, share: boolean) {
	const file = new File([bytes as BlobPart], fileName, { type: 'application/pdf' });
	if (share && navigator.canShare?.({ files: [file] })) {
		try {
			await navigator.share({ files: [file], title: fileName });
			return;
		} catch (e) {
			if ((e as DOMException).name === 'AbortError') return;
		}
	}
	const url = URL.createObjectURL(file);
	const a = document.createElement('a');
	a.href = url;
	a.download = fileName;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
