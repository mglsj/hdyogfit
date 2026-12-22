<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import Share2 from '@lucide/svelte/icons/share-2';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
</script>

<!-- A bill, receipt or statement: its buttons, then a blank sheet of paper. -->
<div class="flex flex-col gap-4">
	<div class="grid gap-2 @lg:grid-cols-2">
		<Button size="xl" disabled>
			<Share2 aria-hidden="true" data-icon="inline-start" />{m.doc_share()}
		</Button>
		<Button size="xl" variant="outline" disabled>
			<Download aria-hidden="true" data-icon="inline-start" />{m.doc_download()}
		</Button>
	</div>
	<div
		aria-hidden="true"
		class="flex aspect-[210/297] w-full flex-col gap-4 rounded-xl border bg-white p-[8%] shadow-sm dark:opacity-80"
	>
		<div class="flex justify-between gap-4">
			<Skeleton class="h-8 w-2/5 bg-black/10" />
			<Skeleton class="h-8 w-1/5 bg-black/10" />
		</div>
		<Skeleton class="h-4 w-1/3 bg-black/10" />
		<Skeleton class="mt-6 h-6 w-full bg-black/10" />
		{#each [0, 1, 2] as i (i)}<Skeleton class="h-4 w-full bg-black/10" />{/each}
		<Skeleton class="mt-4 h-6 w-1/3 self-end bg-black/10" />
	</div>
</div>
