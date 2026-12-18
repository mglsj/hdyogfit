<script lang="ts">
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';

	const errorId = $props.id();

	/** Seven big day chips backed by a multiple selection. `checkbox(day)` returns the input attributes. */
	let {
		errors,
		legend,
		checkbox,
		onchange
	}: {
		errors?: { message: string }[];
		legend: string;
		onchange: (days: string[]) => void;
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
	const selected = $derived(days.map(([day]) => day).filter((day) => checkbox(day).checked));
</script>

<Field.Set>
	<Field.Legend id="{errorId}-legend" class="mb-2 text-sm font-medium">{legend}</Field.Legend>
	<ToggleGroup.Root
		type="multiple"
		spacing={1}
		variant="outline"
		aria-labelledby="{errorId}-legend"
		value={selected}
		onValueChange={onchange}
		class="grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,max(3rem,48px)),1fr))] gap-1"
	>
		{#each days as [value, label] (value)}
			<ToggleGroup.Item
				{value}
				aria-invalid={checkbox(value)['aria-invalid']}
				aria-describedby={errors?.length ? errorId : undefined}
				class="min-h-12 w-full rounded-lg text-base aria-pressed:bg-primary aria-pressed:text-primary-foreground data-[state=on]:bg-primary"
			>
				{label()}
			</ToggleGroup.Item>
			{#if selected.includes(value)}<input type="hidden" name={checkbox(value).name} {value} />{/if}
		{/each}
	</ToggleGroup.Root>
	<Field.Error id={errorId} {errors} />
</Field.Set>
