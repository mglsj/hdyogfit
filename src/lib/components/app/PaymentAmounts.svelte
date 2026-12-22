<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { rupeesToPaise } from '#lib/domain/pricing.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** How much came in cash and UPI, and when. Shared by recording and editing a payment. */
	let {
		cash = $bindable(),
		upi = $bindable(),
		receivedOn = $bindable(),
		hint
	}: { cash: string; upi: string; receivedOn: string; hint?: Snippet } = $props();

	const wrong = (s: string) => s.trim() !== '' && rupeesToPaise(s) === null;
</script>

<Field.Group>
	<div class="paired-grid grid gap-3">
		<Field.Field>
			<Field.Label for="cash">{m.pay_cash()}</Field.Label>
			<Input
				name="cash"
				type="text"
				enterkeyhint="next"
				id="cash"
				aria-invalid={wrong(cash)}
				aria-describedby={wrong(cash) ? 'amount-error' : undefined}
				class="min-h-14 text-xl"
				inputmode="decimal"
				autocomplete="off"
				bind:value={cash}
			/>
		</Field.Field>
		<Field.Field>
			<Field.Label for="upi">{m.pay_upi()}</Field.Label>
			<Input
				name="upi"
				type="text"
				enterkeyhint="next"
				id="upi"
				aria-invalid={wrong(upi)}
				aria-describedby={wrong(upi) ? 'amount-error' : undefined}
				class="min-h-14 text-xl"
				inputmode="decimal"
				autocomplete="off"
				bind:value={upi}
			/>
		</Field.Field>
	</div>
	{#if wrong(cash) || wrong(upi)}
		<Field.Error id="amount-error" aria-live="polite" class="text-base">
			{m.err_invalid_amount()}
		</Field.Error>
	{:else}
		{@render hint?.()}
	{/if}

	<Field.Field>
		<Field.Label for="receivedOn">{m.pay_date()}</Field.Label>
		<Input
			name="receivedOn"
			autocomplete="off"
			enterkeyhint="next"
			id="receivedOn"
			type="date"
			class="min-h-12 text-base"
			max={studioToday()}
			bind:value={receivedOn}
		/>
	</Field.Field>
</Field.Group>
