<script lang="ts" generics="T extends string">
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils.js';

	const errorId = $props.id();

	/**
	 * Big tappable radio options. Easier than a dropdown for 2–4 choices.
	 * `radio(value)` returns the input attributes, e.g. `(v) => form.fields.category.as('radio', v)`.
	 */
	let {
		errors,
		hint,
		legend,
		options,
		radio,
		onselect,
		columns = 2
	}: {
		hint?: string;
		errors?: { message: string }[];
		legend: string;
		options: { value: T; label: string; description?: string }[];
		onselect: (value: T) => void;
		radio: (value: T) => HTMLInputAttributes;
		columns?: 1 | 2 | 3;
	} = $props();
	const describedBy = $derived(
		[hint && errorId + '-hint', errors?.length && errorId].filter(Boolean).join(' ') || undefined
	);
	const selected = $derived(options.find((o) => radio(o.value).checked));
	// Short one-word choices (Female / Male / Other) fit side by side even on a phone.
	const short = $derived(options.every((o) => o.label.length <= 8 && !o.description));
	const compact = $derived(columns === 3 && short);
</script>

<Field.Set class="@container flex flex-col gap-2">
	<Field.Legend id="{errorId}-legend" class="mb-2 text-sm font-medium">{legend}</Field.Legend>
	<RadioGroup.Root
		aria-labelledby="{errorId}-legend"
		name={selected ? (radio(selected.value).name ?? undefined) : undefined}
		value={selected?.value ?? ''}
		onValueChange={(value) => {
			const option = options.find((o) => o.value === value);
			if (option) onselect(option.value);
		}}
		class={cn(
			'grid gap-2',
			columns === 1
				? 'grid-cols-1'
				: columns === 2
					? '@xs:grid-cols-2'
					: short
						? '@3xs:grid-cols-3'
						: '@md:grid-cols-3'
		)}
	>
		{#each options as option (option.value)}
			<Field.Label for="{errorId}-{option.value}" class="cursor-pointer bg-card text-base">
				<Field.Field
					orientation="horizontal"
					class={cn('min-h-12', compact && 'gap-2 p-3!')}
					data-invalid={errors?.length ? true : undefined}
				>
					<RadioGroup.Item
						value={option.value}
						id="{errorId}-{option.value}"
						aria-invalid={radio(option.value)['aria-invalid']}
						aria-describedby={describedBy}
						class="size-5"
					/>
					<Field.Content>
						<span class={cn('font-medium', compact && 'whitespace-nowrap')}>{option.label}</span>
						{#if option.description}
							<span class="text-sm text-muted-foreground">{option.description}</span>
						{/if}
					</Field.Content>
				</Field.Field>
			</Field.Label>
		{/each}
	</RadioGroup.Root>
	{#if hint}<Field.Description id="{errorId}-hint">{hint}</Field.Description>{/if}
	<Field.Error id={errorId} {errors} />
</Field.Set>
