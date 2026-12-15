<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getExpenseSetup, getStudio, keepReminder, saveStudio } from '../money.remote';

	const studio = $derived(await getStudio());
	const setup = $derived(await getExpenseSetup());
	const s = $derived(saveStudio.fields);
	const r = $derived(keepReminder.fields);
	const name = (c: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? c.nameHi : c.nameEn;
	const categoryName = (code: string) => {
		const found = setup.categories.find((c) => c.code === code);
		return found ? name(found) : code;
	};
</script>

<PageHeader title={m.studio_title()} back="/finance" />

<Section title={m.studio_title()}>
	<p class="text-muted-foreground">{m.studio_hint()}</p>
	<form {...saveStudio} class="flex flex-col gap-4" novalidate>
		<Field.Group>
			{#each [['name', m.studio_name()], ['address', m.studio_address()], ['phone', m.studio_phone()], ['upiId', m.studio_upi()], ['upiName', m.studio_upi_name()]] as const as [key, label] (key)}
				<Field.Field data-invalid={s[key].issues() ? true : undefined}>
					<Field.Label for="studio-{key}">{label}</Field.Label>
					<Input id="studio-{key}" class="h-12 text-base" {...s[key].as('text', studio[key])} />
					<Field.Error errors={s[key].issues()} />
				</Field.Field>
			{/each}
		</Field.Group>
		<SaveBar
			pending={saveStudio.pending > 0}
			issues={s.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
</Section>

<Section title={m.reminders_title()}>
	<p class="text-muted-foreground">{m.reminders_hint()}</p>
	{#each setup.reminders as reminder (reminder.id)}
		<div
			class="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 {reminder.active
				? ''
				: 'opacity-60'}"
		>
			<div>
				<p class="font-medium">{reminder.title}</p>
				<p class="text-sm text-muted-foreground">
					{categoryName(reminder.category)} · {m.money_reminder_line({ day: reminder.dayOfMonth })}
					{#if reminder.amountPaise}· {formatRupees(reminder.amountPaise)}{/if}
					{#if !reminder.active}· {m.reminder_paused()}{/if}
				</p>
			</div>
		</div>
	{:else}
		<p class="text-muted-foreground">{m.reminders_none()}</p>
	{/each}

	<form {...keepReminder} class="mt-2 flex flex-col gap-4 rounded-xl border p-4" novalidate>
		<h3 class="font-semibold">{m.reminder_add()}</h3>
		<Field.Group>
			<Field.Field data-invalid={r.title.issues() ? true : undefined}>
				<Field.Label for="reminder-title">{m.reminder_name()}</Field.Label>
				<Input id="reminder-title" class="h-12 text-base" {...r.title.as('text')} />
				<Field.Error errors={r.title.issues()} />
			</Field.Field>
			<Field.Field data-invalid={r.category.issues() ? true : undefined}>
				<Field.Label for="reminder-kind">{m.reminder_kind()}</Field.Label>
				<NativeSelect.Root
					id="reminder-kind"
					class="h-12 text-base"
					{...r.category.as('select', setup.categories[0]?.code ?? '')}
				>
					{#each setup.categories as c (c.code)}
						<NativeSelect.Option value={c.code}>{name(c)}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
				<Field.Error errors={r.category.issues()} />
			</Field.Field>
			<div class="grid grid-cols-2 gap-3">
				<Field.Field data-invalid={r.amount.issues() ? true : undefined}>
					<Field.Label for="reminder-amount">{m.reminder_amount()}</Field.Label>
					<Input
						id="reminder-amount"
						class="h-12 text-base"
						inputmode="decimal"
						{...r.amount.as('text')}
					/>
					<Field.Error errors={r.amount.issues()} />
				</Field.Field>
				<Field.Field data-invalid={r.dayOfMonth.issues() ? true : undefined}>
					<Field.Label for="reminder-day">{m.reminder_day()}</Field.Label>
					<Input
						id="reminder-day"
						class="h-12 text-base"
						inputmode="numeric"
						{...r.dayOfMonth.as('text', '1')}
					/>
					<Field.Error errors={r.dayOfMonth.issues()} />
				</Field.Field>
			</div>
		</Field.Group>
		<SaveBar
			label={m.reminder_add()}
			pending={keepReminder.pending > 0}
			issues={r.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
</Section>
