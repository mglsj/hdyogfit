<script lang="ts">
	import { setField } from '#lib/components/app/labels.ts';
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
			errors={f.category.issues()}
			legend={m.expense_kind()}
			options={setup.categories.map((c) => ({ value: c.code, label: name(c) }))}
			onselect={setField(f.category)}
			radio={(value: string) => f.category.as('radio', value)}
		/>
		{#if adding}
			<Field.Label for="new-kind">{m.expense_new_kind_name()}</Field.Label>
			<div class="flex flex-col gap-2 sm:flex-row">
				<Input
					name="new-kind"
					type="text"
					autocomplete="off"
					enterkeyhint="done"
					class="min-h-12 text-base"
					id="new-kind"
					aria-describedby={problem ? 'kind-problem' : undefined}
					bind:value={newName}
				/>
				<Button size="lg" class="min-h-12" disabled={!newName.trim()} onclick={addKind}>
					{m.save()}
				</Button>
			</div>
			{#if problem}
				<Alert.Root id="kind-problem" variant="destructive">
					<Alert.Description>{problem}</Alert.Description>
				</Alert.Root>
			{/if}
		{:else}
			<Button variant="ghost" class="self-start" onclick={() => (adding = true)}>
				<Plus aria-hidden="true" data-icon="inline-start" />{m.expense_new_kind()}
			</Button>
		{/if}
	</div>

	<Field.Group>
		<Field.Field data-invalid={f.amount.issues() ? true : undefined}>
			<Field.Label for="amount">{m.expense_amount()}</Field.Label>
			<Input
				enterkeyhint="next"
				id="amount"
				aria-describedby={f.amount.issues() ? 'amount-error' : undefined}
				class="min-h-14 text-xl"
				inputmode="decimal"
				autocomplete="off"
				{...f.amount.as('text', reminder?.amountPaise ? String(reminder.amountPaise / 100) : '')}
			/>
			<Field.Error id="amount-error" errors={f.amount.issues()} />
		</Field.Field>

		<ChoiceCards
			errors={f.method.issues()}
			legend={m.expense_paid_from()}
			options={[
				{ value: 'cash', label: methodLabel.cash() },
				{ value: 'bank', label: methodLabel.bank() }
			]}
			onselect={setField(f.method)}
			radio={(value: 'cash' | 'bank') => f.method.as('radio', value)}
		/>

		<Field.Field data-invalid={f.spentOn.issues() ? true : undefined}>
			<Field.Label for="spentOn">{m.expense_date()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="spentOn"
				aria-describedby={f.spentOn.issues() ? 'spentOn-error' : undefined}
				class="min-h-12 text-base"
				max={setup.today}
				{...f.spentOn.as('date', setup.today)}
			/>
			<Field.Error id="spentOn-error" errors={f.spentOn.issues()} />
		</Field.Field>

		<Field.Field>
			<Field.Label for="payee">
				{m.expense_payee()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="next"
				id="payee"
				aria-describedby={f.payee.issues() ? 'payee-error' : undefined}
				class="min-h-12 text-base"
				{...f.payee.as('text', reminder?.title ?? '')}
			/>
			<Field.Error id="payee-error" errors={f.payee.issues()} />
		</Field.Field>

		<Field.Field>
			<Field.Label for="note">
				{m.expense_note()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="note"
				aria-describedby={f.note.issues() ? 'note-error' : undefined}
				class="min-h-12 text-base"
				{...f.note.as('text')}
			/>
			<Field.Error id="note-error" errors={f.note.issues()} />
		</Field.Field>
	</Field.Group>

	<SaveBar
		pending={addExpense.pending > 0}
		issues={f.allIssues()?.filter((i) => !i.path?.length)}
	/>
</form>
