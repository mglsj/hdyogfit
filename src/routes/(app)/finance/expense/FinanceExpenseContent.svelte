<script lang="ts">
	import { studioToday } from '#lib/domain/calendar.ts';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import { setField } from '#lib/components/app/labels.ts';
	import Plus from '@lucide/svelte/icons/plus';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import SelectMenu from '#lib/components/app/SelectMenu.svelte';
	import { formatMonth } from '#lib/format.ts';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { methodLabel } from '#lib/components/app/money.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { addExpense, getExpenseSetup, newCategory } from '../money.remote';

	const today = studioToday();
	/** Pay is for this month or one of the last twelve. */
	const months = Array.from({ length: 13 }, (_, i) => {
		const [year, month] = today.split('-').map(Number);
		return new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7);
	});
	const setupQuery = getExpenseSetup();
	const setup = $derived(setupQuery.current);
	const wanted = $derived(page.url.searchParams.get('reminder'));
	const f = $derived(addExpense.fields);
	const reminder = $derived(wanted ? setup?.reminders.find((r) => r.id === wanted) : undefined);
	const name = (c: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? c.nameHi : c.nameEn;

	// Recording a monthly bill: start with its kind chosen.
	$effect(() => {
		if (reminder && !f.category.value()) f.category.set(reminder.category);
	});

	let opId = $state(crypto.randomUUID());
	let conflict = $state(false);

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

<LoadProblem of={setupQuery} />
{#if wanted && !setup}
	<!-- A monthly bill fills in its own amount and name, so wait for them. -->
	<FormSkeleton
		fields={[
			m.expense_kind(),
			m.expense_amount(),
			m.expense_paid_from(),
			m.expense_date(),
			m.expense_payee()
		]}
	/>
{:else}
	<form
		{...addExpense.enhance(async ({ submit }) => {
			conflict = false;
			await submit();
			if (f.opId.issues()?.length) {
				conflict = true;
				opId = crypto.randomUUID();
				await setupQuery.refresh();
			}
		})}
		class="flex flex-col gap-6"
		novalidate
	>
		<input {...f.reminderId.as('hidden', reminder?.id ?? '')} />
		<input {...f.opId.as('hidden', opId)} />
		<div class="flex flex-col gap-2">
			<ChoiceCards
				errors={f.category.issues()}
				legend={m.expense_kind()}
				options={(setup?.categories ?? []).map((c) => ({ value: c.code, label: name(c) }))}
				onselect={setField(f.category)}
				radio={(value: string) => f.category.as('radio', value)}
			/>
			{#if !setup && !setupQuery.error}
				<div class="grid gap-2 @xs:grid-cols-2">
					{#each { length: 6 }, i (i)}<Skeleton class="h-14 w-full" />{/each}
				</div>
			{/if}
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

		{#if setup?.teachers.length}
			<Field.Group>
				<Field.Field data-invalid={f.teacherUserId.issues() ? true : undefined}>
					<Field.Label for="teacher">{m.expense_teacher()}</Field.Label>
					<SelectMenu
						id="teacher"
						aria-describedby={f.teacherUserId.issues() ? 'teacher-error' : undefined}
						{...f.teacherUserId.as('select')}
						empty={m.expense_teacher_none()}
						options={setup.teachers.map((t) => ({ value: t.userId, label: t.name }))}
					/>
					<Field.Error id="teacher-error" errors={f.teacherUserId.issues()} />
				</Field.Field>
				{#if f.teacherUserId.value()}
					<Field.Field data-invalid={f.forMonth.issues() ? true : undefined}>
						<Field.Label for="forMonth">{m.expense_for_month()}</Field.Label>
						<SelectMenu
							id="forMonth"
							aria-describedby={f.forMonth.issues() ? 'forMonth-error' : undefined}
							{...f.forMonth.as('select', '')}
							empty={m.choose()}
							options={months.map((month) => ({ value: month, label: formatMonth(month) }))}
						/>
						<Field.Error id="forMonth-error" errors={f.forMonth.issues()} />
					</Field.Field>
				{/if}
			</Field.Group>
		{/if}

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
					max={today}
					{...f.spentOn.as('date', today)}
				/>
				<Field.Error id="spentOn-error" errors={f.spentOn.issues()} />
			</Field.Field>

			<!-- A teacher's pay is always paid to that teacher. -->
			{#if !f.teacherUserId.value()}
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
			{/if}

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

		{#if conflict}
			<p role="alert" class="text-destructive">{m.err_request_used()}</p>
		{/if}
		<SaveBar
			pending={addExpense.pending > 0}
			issues={f.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
{/if}
