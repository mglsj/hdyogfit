<script lang="ts">
	import * as Item from '#lib/components/ui/item/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';

	/** Stands in for a list of cards (people, classes, bills) at the size the real ones take. */
	let {
		count = 3,
		avatar = false,
		detail = true,
		note = false,
		amount = false,
		action = false
	}: {
		count?: number;
		/** A round picture at the start, as on a person. */
		avatar?: boolean;
		/** A second, smaller line. */
		detail?: boolean;
		/** A third line, such as how far the attendance has got. */
		note?: boolean;
		/** Money or a badge at the end. */
		amount?: boolean;
		/** A square button at the end. */
		action?: boolean;
	} = $props();
</script>

{#each { length: count }, i (i)}
	<Item.Root variant="outline" class="bg-card" aria-hidden="true">
		{#if avatar}
			<Item.Media><Skeleton class="size-12 rounded-full @max-xs:size-9" /></Item.Media>
		{/if}
		<Item.Content class="min-w-0">
			<Skeleton class={i % 2 ? 'my-1 h-4 w-32 max-w-full' : 'my-1 h-4 w-44 max-w-full'} />
			{#if detail}<Skeleton class="my-1 h-3 w-24 max-w-full" />{/if}
			{#if note}<Skeleton class="my-1 h-4 w-36 max-w-full" />{/if}
		</Item.Content>
		{#if amount}<Skeleton class="h-5 w-16" />{/if}
		{#if action}<Skeleton class="size-10" />{/if}
	</Item.Root>
{/each}
