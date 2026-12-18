<script lang="ts">
	import { REGEXP_ONLY_DIGITS, type PinInputRootSnippetProps } from 'bits-ui';
	import * as InputOTP from '#lib/components/ui/input-otp/index.js';

	/**
	 * An Indian mobile number as ten boxes (two groups of five, as it is read aloud).
	 * Shows the national number even when the stored one starts with +91, and accepts a
	 * pasted number in any common form.
	 */
	let {
		id,
		name,
		value,
		invalid = false,
		describedby,
		onchange
	}: {
		id: string;
		name: string;
		value: string | null | undefined;
		invalid?: boolean;
		describedby?: string;
		onchange: (digits: string) => void;
	} = $props();

	function national(text: string) {
		let digits = text.replace(/\D/g, '');
		if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
		if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
		return digits.slice(0, 10);
	}
</script>

<InputOTP.Root
	inputId={id}
	{name}
	maxlength={10}
	pattern={REGEXP_ONLY_DIGITS}
	pasteTransformer={national}
	inputmode="numeric"
	autocomplete="tel-national"
	aria-invalid={invalid || undefined}
	aria-describedby={describedby}
	value={national(value ?? '')}
	onValueChange={onchange}
	class="w-full"
>
	{#snippet children({ cells }: PinInputRootSnippetProps)}
		<div class="flex w-full items-center gap-2">
			{#each [cells.slice(0, 5), cells.slice(5)] as group, i (i)}
				<InputOTP.Group class="flex-1">
					{#each group as cell, j (j)}
						<InputOTP.Slot
							{cell}
							aria-invalid={invalid || undefined}
							class="h-12 min-w-0 flex-1 text-lg tabular-nums"
						/>
					{/each}
				</InputOTP.Group>
			{/each}
		</div>
	{/snippet}
</InputOTP.Root>
