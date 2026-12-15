<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Form-wide problems plus a large Save button that stays reachable above the bottom bar. */
	let {
		pending,
		issues,
		label = m.save()
	}: { pending: boolean; issues?: { message: string }[]; label?: string } = $props();
</script>

{#if issues?.length}
	<Alert.Root variant="destructive">
		<Alert.Description>
			{#each issues as issue, i (i)}<p>{issue.message}</p>{/each}
		</Alert.Description>
	</Alert.Root>
{/if}

<div
	class="sticky bottom-20 z-30 -mx-4 bg-gradient-to-t from-background via-background to-transparent px-4 pt-4 pb-2 md:bottom-0"
>
	<Button type="submit" size="xl" class="w-full" disabled={pending}>
		{#if pending}<Spinner data-icon="inline-start" />{m.saving()}{:else}{label}{/if}
	</Button>
</div>
