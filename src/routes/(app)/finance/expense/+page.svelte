<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { methodLabel } from '#lib/components/app/money.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { addExpense, getExpenseSetup, newCategory } from '../money.remote';

	const setup = $derived(await getExpenseSetup());
	const f = $derived(addExpense.fields);
	const reminder = $derived(
		setup.reminders.find((r) => r.id === page.url.searchParams.get('reminder'))
	);
	const name = (c: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? c.nameHi : c.nameEn;

	// Recording a monthly bill: start with its kind chosen.
	$effect(() => {
		if (reminder && !f.category.value()) f.category.set(reminder.category);
	});

	// One id per visit: a retried save after a lost answer doesn't record the expense twice.
	const opId = crypto.randomUUID();

	let adding = $state(false);
	let newName = $state('');
	let problem = $state<string | null>(null);

	async function addKind() {
		problem = null;
		try {
			const code = await newCategory({ name: newName });
			adding = false;
			newName = '';
			f.category.set(code);
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		}
	}
</script>

<PageHeader title={m.expense_title()} back="/finance" />

<form {...addExpense} class="flex flex-col gap-6" novalidate>
	<input {...f.reminderId.as('hidden', reminder?.id ?? '')} />
	<input {...f.opId.as('hidden', opId)} />
	<div class="flex flex-col gap-2">
		<ChoiceCards
			legend={m.expense_kind()}
			options={setup.categories.map((c) => ({ value: c.code, label: name(c) }))}
			radio={(value: string) => f.category.as('radio', value)}
		/>
		<Field.Error errors={f.category.issues()} />
		{#if adding}
			<div class="flex gap-2">
				<Input
					class="h-12 text-base"
					placeholder={m.expense_new_kind_name()}
					bind:value={newName}
				/>
				<Button size="lg" class="h-12" disabled={!newName.trim()} onclick={addKind}>
					{m.save()}
				</Button>
			</div>
			{#if problem}
				<Alert.Root variant="destructive">
					<Alert.Description>{problem}</Alert.Description>
				</Alert.Root>
			{/if}
		{:else}
			<Button variant="ghost" class="self-start" onclick={() => (adding = true)}>
				<Plus data-icon="inline-start" />{m.expense_new_kind()}
			</Button>
		{/if}
	</div>

	<Field.Group>
		<Field.Field data-invalid={f.amount.issues() ? true : undefined}>
			<Field.Label for="amount">{m.expense_amount()}</Field.Label>
			<Input
				id="amount"
				class="h-14 text-xl"
				inputmode="decimal"
				autocomplete="off"
				{...f.amount.as('text', reminder?.amountPaise ? String(reminder.amountPaise / 100) : '')}
			/>
			<Field.Error errors={f.amount.issues()} />
		</Field.Field>

		<ChoiceCards
			legend={m.expense_paid_from()}
			options={[
				{ value: 'cash', label: methodLabel.cash() },
				{ value: 'bank', label: methodLabel.bank() }
			]}
			radio={(value: 'cash' | 'bank') => f.method.as('radio', value)}
		/>
		<Field.Error errors={f.method.issues()} />

		<Field.Field data-invalid={f.spentOn.issues() ? true : undefined}>
			<Field.Label for="spentOn">{m.expense_date()}</Field.Label>
			<Input
				id="spentOn"
				class="h-12 text-base"
				max={setup.today}
				{...f.spentOn.as('date', setup.today)}
			/>
			<Field.Error errors={f.spentOn.issues()} />
		</Field.Field>

		<Field.Field>
			<Field.Label for="payee">
				{m.expense_payee()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input id="payee" class="h-12 text-base" {...f.payee.as('text', reminder?.title ?? '')} />
		</Field.Field>

		<Field.Field>
			<Field.Label for="note">
				{m.expense_note()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input id="note" class="h-12 text-base" {...f.note.as('text')} />
		</Field.Field>
	</Field.Group>

	<SaveBar
		pending={addExpense.pending > 0}
		issues={f.allIssues()?.filter((i) => !i.path?.length)}
	/>
</form>
