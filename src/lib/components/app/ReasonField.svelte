<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Optional "why the change?" box; the answer goes into the audit log. */
	let { input }: { input: ComponentProps<typeof Input> } = $props();
</script>

<Field.Field>
	<Field.Label for="reason">{m.form_reason()}</Field.Label>
	<Input id="reason" {...input} />
	<Field.Description>{m.form_reason_hint()}</Field.Description>
</Field.Field>
