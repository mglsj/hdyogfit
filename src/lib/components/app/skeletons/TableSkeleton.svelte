<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
</script>

<!-- A report: a heading row and lines of figures. -->
<div aria-hidden="true" class="overflow-hidden rounded-xl border bg-card">
	<div class="flex gap-4 border-b bg-muted px-3 py-4">
		{#each ['w-1/3', 'w-1/5', 'w-1/5', 'w-1/5'] as width, i (i)}<Skeleton
				class="h-5 {width}"
			/>{/each}
	</div>
	{#each { length: 8 }, i (i)}
		<div class="flex gap-4 border-b px-3 py-3 last:border-b-0">
			<Skeleton class={i % 2 ? 'h-4 w-1/4' : 'h-4 w-1/3'} />
			{#each [0, 1, 2] as j (j)}<Skeleton class="ml-auto h-4 w-1/6" />{/each}
		</div>
	{/each}
</div>
