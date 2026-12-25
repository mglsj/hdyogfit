<script lang="ts">
	import { online } from 'svelte/reactivity/window';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import PageHeader from './PageHeader.svelte';

	/** What a page that can't be shown says. Inside the app, the menu stays around it. */
	let { inApp = false }: { inApp?: boolean } = $props();

	/** Trying again can't help when the page doesn't exist or isn't for this person. */
	const final = $derived(page.status === 404 || page.status === 403);
	const problem = $derived(
		page.status === 404
			? m.not_found()
			: page.status === 403
				? m.not_allowed()
				: online.current === false
					? m.no_internet()
					: m.something_wrong()
	);
</script>

<!-- Inside the app, the page header names the tab. -->
<svelte:head>
	{#if !inApp}<title>{problem} · {m.app_name()}</title>{/if}
</svelte:head>

{#snippet actions()}
	{#if !final}
		<Button type="button" size="xl" onclick={() => location.reload()}>{m.retry()}</Button>
	{/if}
	<Button href="/" size="xl" variant={final ? 'default' : 'outline'}>{m.go_home()}</Button>
{/snippet}

{#if inApp}
	<PageHeader title={problem} />
	<div class="flex flex-wrap gap-2">{@render actions()}</div>
{:else}
	<main class="flex min-h-dvh items-center justify-center p-6">
		<Empty.Root>
			<Empty.Header>
				<h1 class="text-xl font-semibold">{problem}</h1>
			</Empty.Header>
			<Empty.Content>{@render actions()}</Empty.Content>
		</Empty.Root>
	</main>
{/if}
