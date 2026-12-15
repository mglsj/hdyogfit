<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<section class="mb-6 flex flex-col gap-2">
	<h2 class="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
	{@render children()}
</section>
