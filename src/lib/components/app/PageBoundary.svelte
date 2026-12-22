<script lang="ts">
	import { browser } from '$app/env';
	import { refreshAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import PageHeader from './PageHeader.svelte';

	// Wrap only what waits for data: headings, filters and buttons belong outside, or in
	// the skeleton as themselves. A new `key` (another day, month or filter) shows the
	// skeleton again straight away; without one Svelte keeps the previous results on
	// screen until the new ones arrive, which suits typing in a search box.
	let {
		children,
		clientOnly = false,
		skeleton,
		key,
		title,
		back
	}: {
		children: Snippet;
		/** The offline roster shell must never embed personal records. */
		clientOnly?: boolean;
		/** This page's own layout, with placeholders only where data goes. */
		skeleton: Snippet;
		key?: string;
		/** Only needed when the real header depends on the query. */
		title?: string;
		back?: string;
	} = $props();

	// A remount alone can reuse Kit's rejected query promise. Refresh the
	// cache before asking Svelte to create the content again.
	let retrying = $state(false);
	async function retry(reset: () => void) {
		retrying = true;
		try {
			await refreshAll();
			reset();
		} catch {
			// Stay on the recovery screen if the connection is still down.
		} finally {
			retrying = false;
		}
	}
</script>

{#snippet loading()}
	{#if title}<PageHeader {title} {back} />{/if}
	<div class="contents" data-page-pending>
		<span role="status" class="sr-only">{m.loading()}</span>
		{@render skeleton()}
	</div>
{/snippet}

{#snippet failure(error: unknown, reset: () => void)}
	{#if title}<PageHeader {title} {back} />{/if}
	{@const status = (error as { status?: number } | null)?.status}
	<div role="alert" class="flex flex-col items-start gap-3 rounded-xl border p-4">
		<p>{status === 404 ? m.not_found() : status === 403 ? m.not_allowed() : m.something_wrong()}</p>
		<Button type="button" disabled={retrying} onclick={() => retry(reset)} size="lg">
			{retrying ? m.loading() : m.retry()}
		</Button>
	</div>
{/snippet}

<!-- Server rendering uses the pending snippet unconditionally when supplied.
     Only the offline roster deliberately caches an empty shell. -->
{#key key}
	<svelte:boundary
		pending={browser || clientOnly ? loading : undefined}
		failed={browser ? failure : undefined}
	>
		{#if $effect.pending()}
			<div
				role="status"
				class="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 bg-primary/60 motion-safe:animate-pulse"
			>
				<span class="sr-only">{m.loading()}</span>
			</div>
		{/if}
		{@render children()}
	</svelte:boundary>
{/key}
