<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getExpenseSetup, keepReminder } from '../../finance/money.remote';

	const setupQuery = getExpenseSetup();
	type Setup = Awaited<ReturnType<typeof getExpenseSetup>>;
	const r = $derived(keepReminder.fields);
	const name = (c: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? c.nameHi : c.nameEn;
	const categoryName = (setup: Setup, code: string) => {
		const found = setup.categories.find((c) => c.code === code);
		return found ? name(found) : code;
	};
</script>

<div class="flex flex-col gap-4">
	<p class="text-muted-foreground">{m.reminders_hint()}</p>
	<PageBoundary>
		{#snippet skeleton()}<RowSkeleton count={2} />{/snippet}
		{@const setup = await setupQuery}
		{#each setup.reminders as reminder (reminder.id)}
			<Item.Root variant="outline" class={['bg-card text-base', !reminder.active && 'opacity-60']}>
				<Item.Content>
					<Item.Title class="text-base">{reminder.title}</Item.Title>
					<p class="text-sm text-muted-foreground">
						{categoryName(setup, reminder.category)} · {m.money_reminder_line({
							day: reminder.dayOfMonth
						})}
						{#if reminder.amountPaise}· {formatRupees(reminder.amountPaise)}{/if}
						{#if !reminder.active}· {m.reminder_paused()}{/if}
					</p>
				</Item.Content>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.reminders_none()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</PageBoundary>

	<form
		aria-label={m.reminder_add()}
		{...keepReminder}
		class="mt-2 flex flex-col gap-4 rounded-xl border p-4"
		novalidate
	>
		<h3 class="font-semibold">{m.reminder_add()}</h3>
		<Field.Group>
			<Field.Field data-invalid={r.title.issues() ? true : undefined}>
				<Field.Label for="reminder-title">{m.reminder_name()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id="reminder-title"
					aria-describedby={r.title.issues() ? 'reminder-title-error' : undefined}
					class="min-h-12 text-base"
					{...r.title.as('text')}
				/>
				<Field.Error id="reminder-title-error" errors={r.title.issues()} />
			</Field.Field>
			<Field.Field data-invalid={r.category.issues() ? true : undefined}>
				<Field.Label for="reminder-kind">{m.reminder_kind()}</Field.Label>
				{#if setupQuery.current}
					{@const categories = setupQuery.current.categories}
					<NativeSelect.Root
						autocomplete="off"
						id="reminder-kind"
						aria-describedby={r.category.issues() ? 'reminder-kind-error' : undefined}
						class="min-h-12 text-base"
						{...r.category.as('select', categories[0]?.code ?? '')}
					>
						{#each categories as c (c.code)}
							<NativeSelect.Option value={c.code}>{name(c)}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				{:else}<Skeleton class="h-12 w-full" />{/if}
				<Field.Error id="reminder-kind-error" errors={r.category.issues()} />
			</Field.Field>
			<div class="paired-grid grid gap-3">
				<Field.Field data-invalid={r.amount.issues() ? true : undefined}>
					<Field.Label for="reminder-amount">{m.reminder_amount()}</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="next"
						id="reminder-amount"
						aria-describedby={r.amount.issues() ? 'reminder-amount-error' : undefined}
						class="min-h-12 text-base"
						inputmode="decimal"
						{...r.amount.as('text')}
					/>
					<Field.Error id="reminder-amount-error" errors={r.amount.issues()} />
				</Field.Field>
				<Field.Field data-invalid={r.dayOfMonth.issues() ? true : undefined}>
					<Field.Label for="reminder-day">{m.reminder_day()}</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="done"
						id="reminder-day"
						aria-describedby={r.dayOfMonth.issues() ? 'reminder-day-error' : undefined}
						class="min-h-12 text-base"
						inputmode="numeric"
						{...r.dayOfMonth.as('text', '1')}
					/>
					<Field.Error id="reminder-day-error" errors={r.dayOfMonth.issues()} />
				</Field.Field>
			</div>
		</Field.Group>
		<SaveBar
			label={m.reminder_add()}
			pending={keepReminder.pending > 0}
			issues={r.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
</div>
