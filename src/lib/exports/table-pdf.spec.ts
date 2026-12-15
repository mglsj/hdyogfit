import { expect, it, vi } from 'vitest';
import { tablePdf } from './table-pdf';

it('repeats headings, formats values and saves totals for the last landscape page', async () => {
	const pages: string[][] = [];
	function makeCanvas() {
		const labels: string[] = [];
		pages.push(labels);
		const context = {
			fillRect: vi.fn(),
			fillText: (text: string) => labels.push(text),
			measureText: (text: string) => ({ width: text.length * 10 })
		};
		return {
			getContext: () => context,
			toBlob: (done: BlobCallback, type: string) => {
				expect(type).toBe('image/jpeg');
				done(new Blob([new Uint8Array([255, 216, 255, 217])]));
			}
		} as unknown as HTMLCanvasElement;
	}
	const pdf = await tablePdf(
		{
			name: 'Fees',
			title: 'Fees',
			subtitle: 'April',
			landscape: true,
			columns: [
				{ key: 'day', kind: 'date', label: 'Date' },
				{ key: 'paid', kind: 'money', label: 'Paid' }
			],
			rows: Array.from({ length: 22 }, () => ({ day: '2026-04-01', paid: 150000 })),
			totals: { day: 'Total', paid: 3300000 }
		},
		{ makeCanvas, pageLabel: (n, total) => `${n}/${total}`, generated: 'Today' }
	);
	expect(pages).toHaveLength(2);
	expect(pages[0].slice(0, 6)).toEqual(['Fees', 'April', 'Date', 'Paid', '1 Apr 2026', '₹1,500']);
	expect(pages[0]).not.toContain('Total');
	expect(pages[0].slice(-2)).toEqual(['1/2', 'Today']);
	expect(pages[1]).toEqual([
		'Fees',
		'Date',
		'Paid',
		'1 Apr 2026',
		'₹1,500',
		'Total',
		'₹33,000',
		'2/2',
		'Today'
	]);
	expect(new TextDecoder().decode(pdf)).toContain('/Count 2');
});
