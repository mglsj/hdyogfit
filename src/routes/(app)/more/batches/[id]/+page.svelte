<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { eligibilityLabel, optionsOf } from '#lib/components/app/labels.ts';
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

	let { params }: PageProps = $props();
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
	<form {...timing} class="flex flex-col gap-4 rounded-xl border p-4" novalidate>
		<input {...t.batchId.as('hidden', batch.id)} />
		<WeekdayPicker
			legend={m.batch_days()}
			checkbox={(day: string) =>
				t.weekdays.as('checkbox', day, current?.weekdays.includes(Number(day)) ?? false)}
		/>
		<Field.Error errors={t.weekdays.issues()} />
		<div class="grid grid-cols-2 gap-4">
			<Field.Field>
				<Field.Label for="startTime">{m.batch_start()}</Field.Label>
				<Input id="startTime" {...t.startTime.as('time', current?.startTime ?? '')} />
			</Field.Field>
			<Field.Field data-invalid={t.endTime.issues() ? true : undefined}>
				<Field.Label for="endTime">{m.batch_end()}</Field.Label>
				<Input id="endTime" {...t.endTime.as('time', current?.endTime ?? '')} />
				<Field.Error errors={t.endTime.issues()} />
			</Field.Field>
		</div>
		<Field.Field>
			<Field.Label for="effectiveFrom">{m.batch_change_from()}</Field.Label>
			<Input id="effectiveFrom" {...t.effectiveFrom.as('date', data.today)} />
			<Field.Description>{m.batch_change_hint()}</Field.Description>
		</Field.Field>
		<ReasonField input={t.reason.as('text')} />
		<SaveBar pending={timing.pending > 0} issues={t.allIssues()?.filter((i) => !i.path?.length)} />
	</form>
</Section>

<Section title={m.batch_details()}>
	<form {...details} class="flex flex-col gap-4 rounded-xl border p-4" novalidate>
		<input {...d.id.as('hidden', batch.id)} />
		<Field.Field data-invalid={d.name.issues() ? true : undefined}>
			<Field.Label for="name">{m.batch_name()}</Field.Label>
			<Input id="name" {...d.name.as('text', batch.name)} />
			<Field.Error errors={d.name.issues()} />
		</Field.Field>
		<ChoiceCards
			legend={m.batch_eligibility()}
			columns={1}
			options={optionsOf(eligibilityLabel)}
			radio={(value: string) => d.eligibility.as('radio', value, batch.eligibility === value)}
		/>
		<Field.Field>
			<Field.Label for="instructorUserId">{m.batch_instructor()}</Field.Label>
			<NativeSelect
				id="instructorUserId"
				class="w-full"
				{...d.instructorUserId.as('select', batch.instructorUserId ?? '')}
			>
				<NativeSelectOption value="">{m.batch_no_instructor()}</NativeSelectOption>
				{#each data.teachers as teacher (teacher.userId)}
					<NativeSelectOption value={teacher.userId}>{teacher.displayName}</NativeSelectOption>
				{/each}
			</NativeSelect>
		</Field.Field>
		<Field.Field>
			<Field.Label for="capacity">
				{m.batch_capacity()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				id="capacity"
				inputmode="numeric"
				{...d.capacity.as('text', batch.capacity ? String(batch.capacity) : '')}
			/>
			<Field.Description>{m.batch_capacity_hint()}</Field.Description>
		</Field.Field>
		<Field.Field>
			<Field.Label for="activeUntil">
				{m.batch_ends_on()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input id="activeUntil" {...d.activeUntil.as('date', batch.activeUntil ?? '')} />
			<Field.Description>{m.batch_ends_on_hint()}</Field.Description>
		</Field.Field>
		<SaveBar pending={details.pending > 0} issues={d.allIssues()?.filter((i) => !i.path?.length)} />
	</form>
</Section>

<Section title={m.batch_timing_history()}>
	<ul class="flex flex-col divide-y rounded-xl border bg-card">
		{#each [...batch.schedules].reverse() as version (version.id)}
			<li class="flex flex-col p-4">
				<span class="text-sm text-muted-foreground">
					{m.price_since({ date: formatDate(version.effectiveFrom) })}
				</span>
				<span>{timingText(version)}</span>
			</li>
		{/each}
	</ul>
</Section>
