<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import Share2 from '@lucide/svelte/icons/share-2';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import {
		canvasToPdf,
		drawDocument,
		shareOrDownload,
		type DocumentModel
	} from '#lib/documents/render.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Shows a bill or receipt as it will print, and makes its PDF on the phone. */
	let { doc, fileName }: { doc: DocumentModel; fileName: string } = $props();

	let canvas = $state<HTMLCanvasElement>();
	let busy = $state(false);

	$effect(() => {
		if (!canvas) return;
		const current = canvas;
		const model = doc;
		// Wait for the page font so the drawing matches what's on screen.
		void document.fonts.ready.then(() => drawDocument(current, model));
	});

	async function make(share: boolean) {
		if (!canvas) return;
		busy = true;
		try {
			await document.fonts.ready;
			drawDocument(canvas, doc);
			await shareOrDownload(await canvasToPdf(canvas, doc.number), fileName, share);
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex flex-col gap-4">
	<div class="grid gap-2 sm:grid-cols-2">
		<Button size="xl" disabled={busy} onclick={() => make(true)}>
			{#if busy}<Spinner data-icon="inline-start" />{:else}<Share2 data-icon="inline-start" />{/if}
			{m.doc_share()}
		</Button>
		<Button size="xl" variant="outline" disabled={busy} onclick={() => make(false)}>
			<Download data-icon="inline-start" />
			{m.doc_download()}
		</Button>
	</div>
	<canvas
		bind:this={canvas}
		class="w-full rounded-xl border bg-white shadow-sm"
		style="aspect-ratio: 1240 / 1754"
		aria-label={`${doc.heading} ${doc.number}`}
	></canvas>
</div>
