import { afterEach, expect, it, vi } from 'vitest';
import { shareFile } from './download';

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it('shares the file and respects cancellation', async () => {
	const share = vi
		.fn()
		.mockResolvedValueOnce(undefined)
		.mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'));
	vi.stubGlobal('navigator', { canShare: () => true, share });
	for (let i = 0; i < 2; i++) await shareFile(new Uint8Array([1]), 'fees.pdf', 'application/pdf');
	expect(share).toHaveBeenCalledTimes(2);
	expect(share).toHaveBeenCalledWith({
		title: 'fees.pdf',
		files: [expect.objectContaining({ name: 'fees.pdf', type: 'application/pdf', size: 1 })]
	});
});

it('downloads when sharing is unavailable and releases the URL later', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('navigator', {});
	const anchor = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
	vi.stubGlobal('document', { createElement: () => anchor, body: { appendChild: vi.fn() } });
	const revoke = vi.spyOn(URL, 'revokeObjectURL');
	await shareFile(new Uint8Array([1]), 'fees.pdf', 'application/pdf');
	expect(anchor.download).toBe('fees.pdf');
	expect(anchor.click).toHaveBeenCalledOnce();
	expect(anchor.remove).toHaveBeenCalledOnce();
	expect(revoke).not.toHaveBeenCalled();
	vi.runAllTimers();
	expect(revoke).toHaveBeenCalledWith(anchor.href);
});
