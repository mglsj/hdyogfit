<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Asks "are you sure, and why?" before an action that is kept in the history. */
	let {
		open = $bindable(false),
		title,
		description,
		confirmLabel = m.confirm(),
		destructive = false,
		onconfirm
	}: {
		open?: boolean;
		title: string;
		description: string;
		confirmLabel?: string;
		destructive?: boolean;
		onconfirm: (reason: string) => Promise<unknown>;
	} = $props();

	let reason = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);

	async function confirm() {
		busy = true;
		problem = null;
		try {
			await onconfirm(reason.trim());
			open = false;
			reason = '';
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			busy = false;
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{title}</AlertDialog.Title>
			<AlertDialog.Description class="text-base">{description}</AlertDialog.Description>
		</AlertDialog.Header>
		<div class="flex flex-col gap-2">
			<Label for="reason-dialog">{m.reason_label()}</Label>
			<Input
				name="reason-dialog"
				type="text"
				autocomplete="off"
				enterkeyhint="done"
				id="reason-dialog"
				aria-describedby={problem ? 'reason-problem' : undefined}
				class="min-h-12 text-base"
				bind:value={reason}
			/>
		</div>
		{#if problem}
			<Alert.Root id="reason-problem" variant="destructive">
				<Alert.Description>{problem}</Alert.Description>
			</Alert.Root>
		{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<Button
				class="min-h-12"
				variant={destructive ? 'destructive' : 'default'}
				aria-live="polite"
				disabled={busy || !reason.trim()}
				onclick={confirm}
			>
				{#if busy}<Spinner
						aria-hidden="true"
						data-icon="inline-start"
					/>{m.saving()}{:else}{confirmLabel}{/if}
			</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
