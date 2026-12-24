<script lang="ts">
	import { studioToday } from '#lib/domain/calendar.ts';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { setField } from '#lib/components/app/labels.ts';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { methodLabel } from '#lib/components/app/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { addMovement, getMovementSetup } from '../money.remote';

	const today = studioToday();
	const setup = getMovementSetup();
	const f = $derived(addMovement.fields);
	const kind = $derived(f.kind.value());
	const needsOwner = $derived(kind === 'investment' || kind === 'withdrawal');
	let opId = $state(crypto.randomUUID());
	let conflict = $state(false);
	const needsMethod = $derived(needsOwner || kind === 'opening');
</script>

<form
	{...addMovement.enhance(async ({ submit }) => {
		conflict = false;
		await submit();
		if (f.opId.issues()?.length) {
			conflict = true;
			opId = crypto.randomUUID();
			await setup.refresh();
		}
	})}
	class="flex flex-col gap-6"
	novalidate
>
	<input {...f.opId.as('hidden', opId)} />
	<ChoiceCards
		errors={f.kind.issues()}
		legend={m.move_kind()}
		columns={1}
		options={[
			{ value: 'investment', label: m.move_investment() },
			{ value: 'withdrawal', label: m.move_withdrawal() },
			{ value: 'deposit', label: m.move_deposit() },
			{ value: 'cash_withdrawal', label: m.move_cash_withdrawal() },
			{ value: 'opening', label: m.move_opening(), description: m.move_opening_hint() }
		]}
		onselect={setField(f.kind)}
		radio={(value: 'investment' | 'withdrawal' | 'deposit' | 'cash_withdrawal' | 'opening') =>
			f.kind.as('radio', value)}
	/>

	{#if needsOwner}
		<ChoiceCards
			errors={f.ownerUserId.issues()}
			legend={m.move_owner()}
			options={(setup.current?.owners ?? []).map((o) => ({ value: o.userId, label: o.name }))}
			onselect={setField(f.ownerUserId)}
			radio={(value: string) => f.ownerUserId.as('radio', value)}
		/>
		<LoadProblem of={setup} />
		{#if !setup.ready && !setup.error}<Skeleton class="h-14 w-full" />{/if}
	{/if}

	{#if needsMethod}
		<ChoiceCards
			errors={f.method.issues()}
			legend={m.move_method()}
			options={[
				{ value: 'cash', label: methodLabel.cash() },
				{ value: 'bank', label: methodLabel.bank() }
			]}
			onselect={setField(f.method)}
			radio={(value: 'cash' | 'bank') => f.method.as('radio', value)}
		/>
	{/if}

	<Field.Group>
		<Field.Field data-invalid={f.amount.issues() ? true : undefined}>
			<Field.Label for="amount">{m.move_amount()}</Field.Label>
			<Input
				enterkeyhint="next"
				id="amount"
				aria-describedby={f.amount.issues() ? 'amount-error' : undefined}
				class="min-h-14 text-xl"
				inputmode="decimal"
				autocomplete="off"
				{...f.amount.as('text')}
			/>
			<Field.Error id="amount-error" errors={f.amount.issues()} />
		</Field.Field>
		<Field.Field data-invalid={f.date.issues() ? true : undefined}>
			<Field.Label for="date">{m.move_date()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="date"
				aria-describedby={f.date.issues() ? 'date-error' : undefined}
				class="min-h-12 text-base"
				max={today}
				{...f.date.as('date', today)}
			/>
			<Field.Error id="date-error" errors={f.date.issues()} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="note">
				{m.move_note()} <span class="text-muted-foreground">({m.optional()})</span>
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

	{#if conflict}
		<p role="alert" class="text-destructive">{m.err_request_used()}</p>
	{/if}
	<SaveBar
		pending={addMovement.pending > 0}
		issues={f.allIssues()?.filter((i) => !i.path?.length)}
	/>
</form>
