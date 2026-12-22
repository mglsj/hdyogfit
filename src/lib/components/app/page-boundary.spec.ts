import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import PageBoundary from './PageBoundary.svelte';

const skeleton = createRawSnippet(() => ({ render: () => '<p>Roster outline</p>' }));

it('renders page content on the first server request', async () => {
	const children = createRawSnippet(() => ({ render: () => '<p>Class list</p>' }));
	const { body } = await render(PageBoundary, { props: { skeleton, children } });
	expect(body).toContain('Class list');
	expect(body).not.toContain('data-page-pending');
});

it('never evaluates the roster when rendering the cacheable attendance shell', async () => {
	const draw = vi.fn(() => '<p>Private roster</p>');
	const children = createRawSnippet(() => ({ render: draw }));
	const { body } = await render(PageBoundary, {
		props: { clientOnly: true, skeleton, children }
	});
	expect(draw).not.toHaveBeenCalled();
	expect(body).toContain('data-page-pending');
	expect(body).toContain('Roster outline');
	expect(body).not.toContain('Private roster');
});
