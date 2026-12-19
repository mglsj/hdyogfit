<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import type { SkeletonShape } from './page-skeleton.ts';

	let { shape }: { shape: SkeletonShape } = $props();
</script>

<div role="status" data-page-pending>
	<span class="sr-only">{m.loading()}</span>
	<div aria-hidden="true" class="flex flex-col gap-2">
		{#if shape === 'form'}
			{#each [0, 1, 2, 3, 4] as i (i)}
				<Skeleton class="h-5 w-32" />
				<Skeleton class="mb-4 h-12 w-full" />
			{/each}
		{:else if shape === 'cards' || shape === 'profile'}
			{#if shape === 'profile'}
				<div class="mb-4 flex items-center gap-4">
					<Skeleton class="size-16 rounded-full" />
					<Skeleton class="h-6 w-1/2" />
				</div>
			{/if}
			{#each [0, 1, 2] as i (i)}
				<Skeleton class="mb-2 h-6 w-40" />
				<div class="mb-4 flex flex-col gap-4 rounded-xl border p-4">
					<Skeleton class="h-6 w-2/3" />
					<Skeleton class="h-4 w-full" />
					<Skeleton class="h-4 w-1/2" />
				</div>
			{/each}
		{:else}
			{#if shape === 'members'}
				<Skeleton class="mb-2 h-12 w-full" />
				<Skeleton class="mb-2 h-12 w-3/4 rounded-full" />
			{/if}
			<Skeleton class="mb-1 h-6 w-32" />
			{#each [0, 1, 2, 3, 4, 5, 6, 7] as i (i)}
				<div
					class={cn(
						'flex items-center gap-3 rounded-xl border px-4',
						shape === 'roster' ? 'min-h-16' : 'min-h-20'
					)}
				>
					{#if shape === 'members'}<Skeleton class="size-12 rounded-full" />{/if}
					<div class="flex flex-1 flex-col gap-2">
						<Skeleton class={i % 2 ? 'h-5 w-1/2' : 'h-5 w-2/3'} />
						{#if shape !== 'roster'}<Skeleton class="h-4 w-1/3" />{/if}
					</div>
					{#if shape === 'roster'}<Skeleton class="size-11 rounded-full" />{/if}
				</div>
			{/each}
		{/if}
	</div>
</div>
