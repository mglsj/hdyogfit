<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { methodLabel } from '#lib/components/app/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { addMovement, getMovementSetup } from '../money.remote';

	const setup = $derived(await getMovementSetup());
	const f = $derived(addMovement.fields);
	const kind = $derived(f.kind.value());
	const needsOwner = $derived(kind === 'investment' || kind === 'withdrawal');
	// One id per visit: a retried save after a lost answer doesn't move money twice.
	const opId = crypto.randomUUID();
	const needsMethod = $derived(needsOwner || kind === 'opening');
</script>

<PageHeader title={m.move_title()} back="/finance" />

<form {...addMovement} class="flex flex-col gap-6" novalidate>
	<input {...f.opId.as('hidden', opId)} />
	<ChoiceCards
		legend={m.move_kind()}
		columns={1}
		options={[
			{ value: 'investment', label: m.move_investment() },
			{ value: 'withdrawal', label: m.move_withdrawal() },
			{ value: 'deposit', label: m.move_deposit() },
			{ value: 'cash_withdrawal', label: m.move_cash_withdrawal() },
			{ value: 'opening', label: m.move_opening(), description: m.move_opening_hint() }
		]}
		radio={(value: 'investment' | 'withdrawal' | 'deposit' | 'cash_withdrawal' | 'opening') =>
			f.kind.as('radio', value)}
	/>
	<Field.Error errors={f.kind.issues()} />

	{#if needsOwner}
		<ChoiceCards
			legend={m.move_owner()}
			options={setup.owners.map((o) => ({ value: o.userId, label: o.name }))}
			radio={(value: string) => f.ownerUserId.as('radio', value)}
		/>
		<Field.Error errors={f.ownerUserId.issues()} />
	{/if}

	{#if needsMethod}
		<ChoiceCards
			legend={m.move_method()}
			options={[
				{ value: 'cash', label: methodLabel.cash() },
				{ value: 'bank', label: methodLabel.bank() }
			]}
			radio={(value: 'cash' | 'bank') => f.method.as('radio', value)}
		/>
	{/if}

	<Field.Group>
		<Field.Field data-invalid={f.amount.issues() ? true : undefined}>
			<Field.Label for="amount">{m.move_amount()}</Field.Label>
			<Input
				id="amount"
				class="h-14 text-xl"
				inputmode="decimal"
				autocomplete="off"
				{...f.amount.as('text')}
			/>
			<Field.Error errors={f.amount.issues()} />
		</Field.Field>
		<Field.Field data-invalid={f.date.issues() ? true : undefined}>
			<Field.Label for="date">{m.move_date()}</Field.Label>
			<Input
				id="date"
				class="h-12 text-base"
				max={setup.today}
				{...f.date.as('date', setup.today)}
			/>
			<Field.Error errors={f.date.issues()} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="note">
				{m.move_note()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input id="note" class="h-12 text-base" {...f.note.as('text')} />
		</Field.Field>
	</Field.Group>

	<SaveBar
		pending={addMovement.pending > 0}
		issues={f.allIssues()?.filter((i) => !i.path?.length)}
	/>
</form>
