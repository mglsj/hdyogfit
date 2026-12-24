<script lang="ts">
	import { goto } from '$app/navigation';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import LeaveGuard from '#lib/components/app/LeaveGuard.svelte';
	import PaymentAmounts from '#lib/components/app/PaymentAmounts.svelte';
	import { formatRupees, rupeesToPaise } from '#lib/domain/pricing.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { editPayment, getReceipt } from '../../../money.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const receipt = $derived(await getReceipt(params.id));

	const received = (method: 'cash' | 'upi') => {
		const leg = receipt.snapshot.legs.find((l) => l.method === method);
		return leg ? String(leg.amount / 100) : '';
	};
	// Start from what was recorded; typing overrides it.
	let cash = $derived(received('cash'));
	let upi = $derived(received('upi'));
	let receivedOn = $derived(receipt.receivedOn);
	let note = $derived(receipt.snapshot.note ?? '');

	// One id per visit: if saving is retried after a lost answer, the same receipt comes back.
	let opId = $state(crypto.randomUUID());
	let busy = $state(false);
	let problem = $state<string | null>(null);

	const amount = (s: string) => (s.trim() ? rupeesToPaise(s) : 0);
	const total = $derived.by(() => {
		const [a, b] = [amount(cash), amount(upi)];
		return a === null || b === null ? null : a + b;
	});
	const changed = $derived(
		amount(cash) !== amount(received('cash')) ||
			amount(upi) !== amount(received('upi')) ||
			receivedOn !== receipt.receivedOn ||
			note.trim() !== (receipt.snapshot.note ?? '')
	);

	async function save() {
		busy = true;
		problem = null;
		try {
			const saved = await editPayment({ opId, paymentId: params.id, receivedOn, cash, upi, note });
			await goto(`/finance/receipts/${saved.id}`, { replace: true });
		} catch (e) {
			const body = (e as { body?: { code?: string; message?: string } }).body;
			problem = body?.message ?? m.something_wrong();
			if (body?.code === 'request_used') {
				opId = crypto.randomUUID();
				await getReceipt(params.id).refresh();
			}
		} finally {
			busy = false;
		}
	}
</script>

{#if receipt.voidedAt}
	<Alert.Root variant="destructive">
		<Alert.Description class="text-base">{problem ?? m.err_already_voided()}</Alert.Description>
	</Alert.Root>
	{#if receipt.replacement}
		<Button href="/finance/receipts/{receipt.replacement.id}">
			{receipt.replacement.receiptNumber}
		</Button>
	{/if}
{:else}
	<p class="mb-1 text-lg font-medium">{receipt.snapshot.payer}</p>
	<p class="mb-6 text-muted-foreground">{m.pay_edit_hint({ number: receipt.receiptNumber })}</p>

	<form
		class="flex flex-col gap-6"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<LeaveGuard pending={busy} />
		<PaymentAmounts bind:cash bind:upi bind:receivedOn />

		<Field.Field>
			<Field.Label for="note">
				{m.pay_note()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				name="note"
				type="text"
				autocomplete="off"
				enterkeyhint="done"
				id="note"
				class="min-h-12 text-base"
				bind:value={note}
			/>
		</Field.Field>

		{#if problem}
			<Alert.Root variant="destructive">
				<Alert.Description>{problem}</Alert.Description>
			</Alert.Root>
		{/if}

		<div
			class="save-bar sticky bottom-(--nav-space) z-30 bg-gradient-to-t from-background via-background to-transparent px-4 pt-4 pb-2 md:bottom-0"
		>
			<Button
				type="submit"
				aria-live="polite"
				size="xl"
				class="w-full"
				disabled={busy || !total || !changed || !receivedOn}
			>
				{#if busy}<Spinner aria-hidden="true" data-icon="inline-start" />{m.saving()}{:else}
					{m.pay_edit_save({ amount: formatRupees(total ?? 0) })}
				{/if}
			</Button>
		</div>
	</form>
{/if}
