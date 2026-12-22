<script lang="ts">
	import * as Select from '#lib/components/ui/select/index.js';
	import { cn } from '#lib/utils.js';

	type Option = { value: string; label: string };

	/**
	 * A drop-down list. In a form, spread the field: `{...f.batchId.as('select')}`. Elsewhere,
	 * pass `value` and `onselect`.
	 */
	let {
		id,
		name,
		value,
		options,
		empty,
		onselect,
		disabled,
		class: className,
		'aria-label': label,
		'aria-describedby': describedBy,
		'aria-invalid': invalid
	}: {
		id?: string;
		name?: string | null;
		value?: unknown;
		options: Option[];
		/** The first choice, for nothing chosen: "Choose…", "All". */
		empty?: string;
		onselect?: (value: string) => void;
		disabled?: boolean;
		class?: string;
		'aria-label'?: string;
		'aria-describedby'?: string;
		'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling' | null;
	} = $props();

	let input = $state<HTMLInputElement>();
	const all = $derived(empty === undefined ? options : [{ value: '', label: empty }, ...options]);
	const current = $derived(typeof value === 'string' ? value : '');

	function choose(next: string) {
		onselect?.(next);
		if (!input) return;
		// Forms listen for typing: tell them about the choice the same way.
		input.value = next;
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}
</script>

<Select.Root type="single" {disabled} items={all} bind:value={() => current, choose}>
	<Select.Trigger
		{id}
		name={name ?? undefined}
		aria-label={label}
		aria-describedby={describedBy}
		aria-invalid={invalid}
		class={cn('w-full', className)}
	>
		<span class="min-w-0 truncate">{all.find((o) => o.value === current)?.label ?? ''}</span>
	</Select.Trigger>
	<Select.Content class="max-w-[calc(100vw-1rem)]">
		{#each all as option (option.value)}
			<Select.Item value={option.value} label={option.label} class="min-h-12 text-base">
				<span class="min-w-0 whitespace-normal">{option.label}</span>
			</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
{#if name}<input bind:this={input} type="hidden" {name} value={current} {disabled} />{/if}
