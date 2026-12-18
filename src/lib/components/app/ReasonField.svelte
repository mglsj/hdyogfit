<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Optional "why the change?" box; the answer goes into the audit log. */
	let {
		input,
		errors
	}: { input: ComponentProps<typeof Textarea>; errors?: { message: string }[] } = $props();
</script>

<Field.Field>
	<Field.Label for="reason">{m.form_reason()}</Field.Label>
	<Textarea
		autocomplete="off"
		enterkeyhint="done"
		id="reason"
		aria-describedby={errors?.length ? 'reason-hint reason-error' : 'reason-hint'}
		{...input}
	/>
	<Field.Description id="reason-hint">{m.form_reason_hint()}</Field.Description>
	<Field.Error id="reason-error" {errors} />
</Field.Field>
