<script lang="ts">
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** A form whose saved answers are on their way: real labels, empty boxes. */
	let { fields, save = m.save() }: { fields: string[]; save?: string } = $props();
</script>

<div class="flex flex-col gap-6">
	{#each fields as label (label)}
		<div class="flex flex-col gap-3">
			<span class="text-sm font-medium">{label}</span>
			<Skeleton class="h-12 w-full" />
		</div>
	{/each}
	<SaveBar pending={false} disabled label={save} />
</div>
