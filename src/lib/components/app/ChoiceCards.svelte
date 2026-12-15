<script lang="ts" generics="T extends string">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils.js';

	/**
	 * Big tappable radio options. Easier than a dropdown for 2–4 choices.
	 * `radio(value)` returns the input attributes, e.g. `(v) => form.fields.category.as('radio', v)`.
	 */
	let {
		legend,
		options,
		radio,
		columns = 2
	}: {
		legend: string;
		options: { value: T; label: string; description?: string }[];
		radio: (value: T) => HTMLInputAttributes;
		columns?: 1 | 2 | 3;
	} = $props();
</script>

<fieldset class="flex flex-col gap-2">
	<legend class="mb-2 text-sm font-medium">{legend}</legend>
	<div
		class={cn(
			'grid gap-2',
			columns === 1 ? 'grid-cols-1' : columns === 2 ? 'grid-cols-2' : 'grid-cols-3'
		)}
	>
		{#each options as option (option.value)}
			<label
				class="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 bg-card px-3 py-2 transition-colors has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
			>
				<input {...radio(option.value)} class="size-5 shrink-0 accent-(--primary)" />
				<span class="flex flex-col">
					<span class="font-medium">{option.label}</span>
					{#if option.description}
						<span class="text-sm text-muted-foreground">{option.description}</span>
					{/if}
				</span>
			</label>
		{/each}
	</div>
</fieldset>
