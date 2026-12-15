// Builds PWA icons and the in-app logo from LOGO.jpg: bun scripts/make-icons.ts
import sharp from 'sharp';

const src = 'LOGO.jpg';
// Crop the figure (top part, without the wordmark) for small icons.
const figure = await sharp(src).extract({ left: 250, top: 30, width: 780, height: 960 }).toBuffer();

async function square(size: number, padding: number, out: string) {
	const inner = Math.round(size * (1 - padding * 2));
	const art = await sharp(figure)
		.resize(inner, inner, { fit: 'contain', background: '#ffffff' })
		.toBuffer();
	await sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } })
		.composite([{ input: art, gravity: 'center' }])
		.png()
		.toFile(out);
}

await square(192, 0.06, 'static/icon-192.png');
await square(512, 0.06, 'static/icon-512.png');
await square(512, 0.18, 'static/icon-maskable-512.png');
await square(180, 0.08, 'static/apple-touch-icon.png');
await square(48, 0.02, 'static/favicon.png');
await sharp(src).resize(480, 480).webp({ quality: 88 }).toFile('static/logo.webp');
console.log('Icons written to static/');
