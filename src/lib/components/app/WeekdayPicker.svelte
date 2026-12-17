<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';

	const errorId = $props.id();

	/** Seven big day chips backed by checkboxes. `checkbox(day)` returns the input attributes. */
	let {
		errors,
		legend,
		checkbox
	}: {
		errors?: { message: string }[];
		legend: string;
		checkbox: (day: string) => HTMLInputAttributes;
	} = $props();

	const days = [
		['1', m.weekday_1],
		['2', m.weekday_2],
		['3', m.weekday_3],
		['4', m.weekday_4],
		['5', m.weekday_5],
		['6', m.weekday_6],
		['7', m.weekday_7]
	] as const;
</script>

<fieldset>
	<legend class="mb-2 text-sm font-medium">{legend}</legend>
	<div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(3rem,48px)),1fr))] gap-1">
		{#each days as [value, label] (value)}
			<label
				class="flex min-h-12 cursor-pointer items-center justify-center rounded-lg border-2 text-sm font-medium has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
			>
				<input
					aria-describedby={errors?.length ? errorId : undefined}
					{...checkbox(value)}
					class="sr-only"
				/>
				{label()}
			</label>
		{/each}
	</div>
	<Field.Error id={errorId} {errors} />
</fieldset>
