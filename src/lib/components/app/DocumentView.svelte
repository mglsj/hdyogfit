<script lang="ts">
	import { onMount } from 'svelte';
	import Download from '@lucide/svelte/icons/download';
	import Share2 from '@lucide/svelte/icons/share-2';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import {
		canvasToPdf,
		drawDocumentPages,
		shareOrDownload,
		type DocumentModel
	} from '#lib/documents/render.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Shows a bill or receipt as it will print, and makes its PDF on the phone. */
	let { doc, fileName }: { doc: DocumentModel; fileName: string } = $props();

	let ready = $state(false);
	let busy = $state(false);

	onMount(() => {
		void document.fonts.ready.then(() => {
			ready = true;
		});
	});

	const pages = $derived.by(() => {
		if (!ready) return [];
		return drawDocumentPages(doc, () => {
			const canvas = document.createElement('canvas');
			canvas.className = 'w-full rounded-xl border bg-white shadow-sm';
			canvas.setAttribute('aria-label', `${doc.heading} ${doc.number}`);
			return canvas;
		});
	});

	// Puts the drawn pages on screen, again whenever they are redrawn.
	function showPages(node: HTMLDivElement) {
		node.replaceChildren(...pages);
	}

	async function make(share: boolean) {
		busy = true;
		try {
			const bytes = await canvasToPdf(pages, doc.number);
			await shareOrDownload(bytes, fileName, share);
		} finally {
			busy = false;
		}
	}
</script>

<p class="sr-only" role="status">{busy ? m.loading() : ''}</p>

<div class="flex flex-col gap-4">
	<div class="grid gap-2 @lg:grid-cols-2">
		<Button size="xl" disabled={busy || !ready} onclick={() => make(true)}>
			{#if busy}<Spinner aria-hidden="true" data-icon="inline-start" />{:else}<Share2
					aria-hidden="true"
					data-icon="inline-start"
				/>{/if}
			{m.doc_share()}
		</Button>
		<Button size="xl" variant="outline" disabled={busy || !ready} onclick={() => make(false)}>
			<Download aria-hidden="true" data-icon="inline-start" />
			{m.doc_download()}
		</Button>
	</div>
	<div class="flex flex-col gap-4" {@attach showPages}></div>
</div>
