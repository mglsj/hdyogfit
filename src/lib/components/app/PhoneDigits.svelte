<script lang="ts">
	import { REGEXP_ONLY_DIGITS, type PinInputRootSnippetProps } from 'bits-ui';
	import * as InputOTP from '#lib/components/ui/input-otp/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { nationalDigits } from './phone';

	/**
	 * An Indian mobile number as ten boxes (two groups of five, as it is read aloud).
	 * Shows the national number even when the stored one starts with +91, and accepts a
	 * pasted number in any common form. Numbers here are usually someone else's (a member,
	 * a guardian), so the browser isn't asked to fill in the owner's own.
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

	let tooLong = $state(false);

	function pasted(text: string) {
		const digits = nationalDigits(text);
		tooLong = digits === null;
		// Anything that isn't digits makes the boxes ignore the paste.
		return digits ?? '-';
	}
</script>

<InputOTP.Root
	inputId={id}
	{name}
	maxlength={10}
	pattern={REGEXP_ONLY_DIGITS}
	pasteTransformer={pasted}
	inputmode="numeric"
	autocomplete="off"
	aria-invalid={invalid || tooLong || undefined}
	aria-describedby={[describedby, tooLong && `${id}-too-long`].filter(Boolean).join(' ') ||
		undefined}
	value={nationalDigits(value ?? '') ?? ''}
	onValueChange={(digits: string) => {
		tooLong = false;
		onchange(digits);
	}}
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
{#if tooLong}
	<p id="{id}-too-long" role="alert" class="text-sm text-destructive">{m.form_phone_too_long()}</p>
{/if}
