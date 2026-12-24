<script lang="ts">
	import LeaveGuard from './LeaveGuard.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Form-wide problems plus a large Save button that stays reachable above the bottom bar.
	 * Leaving with unsaved changes asks first.
	 */
	let {
		pending,
		issues,
		label = m.save(),
		disabled = false
	}: {
		pending: boolean;
		disabled?: boolean;
		issues?: { message: string }[];
		label?: string;
	} = $props();

	let bar: HTMLDivElement;
	// Only move focus after a submission, never as someone types.
	let wasPending = false;
	$effect(() => {
		if (wasPending && !pending) {
			const invalid = bar.closest('form')?.querySelector<HTMLElement>('[aria-invalid="true"]');
			const details = invalid?.closest('details');
			if (details) details.open = true;
			invalid?.focus();
		}
		wasPending = pending;
	});
</script>

<LeaveGuard {pending} />

{#if issues?.length}
	<Alert.Root variant="destructive">
		<Alert.Description>
			{#each issues as issue, i (i)}<p>{issue.message}</p>{/each}
		</Alert.Description>
	</Alert.Root>
{/if}

<div
	bind:this={bar}
	class="save-bar sticky bottom-(--nav-space) z-30 bg-gradient-to-t from-background via-background to-transparent px-4 pt-4 pb-2 md:bottom-0"
>
	<Button aria-live="polite" type="submit" size="xl" class="w-full" disabled={pending || disabled}>
		{#if pending}<Spinner
				aria-hidden="true"
				data-icon="inline-start"
			/>{m.saving()}{:else}{label}{/if}
	</Button>
</div>
