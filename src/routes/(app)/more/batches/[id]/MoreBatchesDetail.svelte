<script lang="ts">
	import * as Item from '#lib/components/ui/item/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { eligibilityLabel, optionsOf, setField } from '#lib/components/app/labels.ts';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import ReasonField from '#lib/components/app/ReasonField.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import WeekdayPicker from '#lib/components/app/WeekdayPicker.svelte';
	import { timingText } from '#lib/components/app/schedule-text.ts';
	import { scheduleOn } from '#lib/domain/calendar.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { changeTiming, editBatch, getBatchDetail } from '../../schedule.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const data = $derived(await getBatchDetail(params.id));
	const batch = $derived(data.batch);
	const current = $derived(scheduleOn(batch, data.today) ?? batch.schedules.at(-1));

	const details = $derived(editBatch.for(params.id));
	const timing = $derived(changeTiming.for(params.id));
	const d = $derived(details.fields);
	const t = $derived(timing.fields);
</script>

<PageHeader title={batch.name} back="/more/batches" />

<Section title={m.batch_change_timing()}>
	<form
		aria-label={m.batch_change_timing()}
		{...timing}
		class="flex flex-col gap-4 rounded-xl border p-4"
		novalidate
	>
		<input {...t.batchId.as('hidden', batch.id)} />
		<WeekdayPicker
			errors={t.weekdays.issues()}
			legend={m.batch_days()}
			onchange={setField(t.weekdays)}
			checkbox={(day: string) =>
				t.weekdays.as('checkbox', day, current?.weekdays.includes(Number(day)) ?? false)}
		/>
		<div class="paired-grid grid gap-4">
			<Field.Field>
				<Field.Label for="startTime">{m.batch_start()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id="startTime"
					aria-describedby={t.startTime.issues() ? 'startTime-error' : undefined}
					{...t.startTime.as('time', current?.startTime ?? '')}
				/>
				<Field.Error id="startTime-error" errors={t.startTime.issues()} />
			</Field.Field>
			<Field.Field data-invalid={t.endTime.issues() ? true : undefined}>
				<Field.Label for="endTime">{m.batch_end()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id="endTime"
					aria-describedby={t.endTime.issues() ? 'endTime-error' : undefined}
					{...t.endTime.as('time', current?.endTime ?? '')}
				/>
				<Field.Error id="endTime-error" errors={t.endTime.issues()} />
			</Field.Field>
		</div>
		<Field.Field>
			<Field.Label for="effectiveFrom">{m.batch_change_from()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="effectiveFrom"
				aria-describedby={t.effectiveFrom.issues()
					? 'effectiveFrom-hint effectiveFrom-error'
					: 'effectiveFrom-hint'}
				{...t.effectiveFrom.as('date', data.today)}
			/>
			<Field.Description id="effectiveFrom-hint">{m.batch_change_hint()}</Field.Description>
			<Field.Error id="effectiveFrom-error" errors={t.effectiveFrom.issues()} />
		</Field.Field>
		<ReasonField errors={t.reason.issues()} input={t.reason.as('text')} />
		<SaveBar pending={timing.pending > 0} issues={t.allIssues()?.filter((i) => !i.path?.length)} />
	</form>
</Section>

<Section title={m.batch_details()}>
	<form
		aria-label={m.batch_details()}
		{...details}
		class="flex flex-col gap-4 rounded-xl border p-4"
		novalidate
	>
		<input {...d.id.as('hidden', batch.id)} />
		<Field.Field data-invalid={d.name.issues() ? true : undefined}>
			<Field.Label for="name">{m.batch_name()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="next"
				id="name"
				aria-describedby={d.name.issues() ? 'name-error' : undefined}
				{...d.name.as('text', batch.name)}
			/>
			<Field.Error id="name-error" errors={d.name.issues()} />
		</Field.Field>
		<ChoiceCards
			errors={d.eligibility.issues()}
			legend={m.batch_eligibility()}
			columns={1}
			options={optionsOf(eligibilityLabel)}
			onselect={setField(d.eligibility)}
			radio={(value: string) => d.eligibility.as('radio', value, batch.eligibility === value)}
		/>
		<Field.Field>
			<Field.Label for="instructorUserId">{m.batch_instructor()}</Field.Label>
			<NativeSelect
				autocomplete="off"
				id="instructorUserId"
				aria-describedby={d.instructorUserId.issues() ? 'instructorUserId-error' : undefined}
				class="w-full"
				{...d.instructorUserId.as('select', batch.instructorUserId ?? '')}
			>
				<NativeSelectOption value="">{m.batch_no_instructor()}</NativeSelectOption>
				{#each data.teachers as teacher (teacher.userId)}
					<NativeSelectOption value={teacher.userId}>{teacher.displayName}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<Field.Error id="instructorUserId-error" errors={d.instructorUserId.issues()} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="capacity">
				{m.batch_capacity()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="next"
				id="capacity"
				aria-describedby={d.capacity.issues() ? 'capacity-hint capacity-error' : 'capacity-hint'}
				inputmode="numeric"
				{...d.capacity.as('text', batch.capacity ? String(batch.capacity) : '')}
			/>
			<Field.Description id="capacity-hint">{m.batch_capacity_hint()}</Field.Description>
			<Field.Error id="capacity-error" errors={d.capacity.issues()} />
		</Field.Field>
		<Field.Field>
			<Field.Label for="activeUntil">
				{m.batch_ends_on()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="activeUntil"
				aria-describedby={d.activeUntil.issues()
					? 'activeUntil-hint activeUntil-error'
					: 'activeUntil-hint'}
				{...d.activeUntil.as('date', batch.activeUntil ?? '')}
			/>
			<Field.Description id="activeUntil-hint">{m.batch_ends_on_hint()}</Field.Description>
			<Field.Error id="activeUntil-error" errors={d.activeUntil.issues()} />
		</Field.Field>
		<SaveBar pending={details.pending > 0} issues={d.allIssues()?.filter((i) => !i.path?.length)} />
	</form>
</Section>

<Section title={m.batch_timing_history()}>
	<Item.Group class="gap-0 divide-y rounded-xl border bg-card">
		{#each [...batch.schedules].reverse() as version (version.id)}
			<Item.Root role="listitem" class="flex flex-col items-start p-4 text-base">
				<span class="text-sm text-muted-foreground">
					{m.price_since({ date: formatDate(version.effectiveFrom) })}
				</span>
				<span>{timingText(version)}</span>
			</Item.Root>
		{/each}
	</Item.Group>
</Section>
