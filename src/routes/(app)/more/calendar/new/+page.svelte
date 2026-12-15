<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { addException, getCalendar } from '../../schedule.remote';

	const data = $derived(await getCalendar());
	const f = addException.fields;
	const kind = $derived(f.kind.value() ?? 'holiday');
	const needsBatch = $derived(kind !== 'holiday');
	const needsTimes = $derived(kind === 'rescheduled' || kind === 'special');
</script>

<PageHeader title={m.calendar_add()} back="/more/calendar" />

<form {...addException} class="flex flex-col gap-6" novalidate>
	<ChoiceCards
		legend={m.calendar_kind()}
		columns={1}
		options={[
			{ value: 'holiday', label: m.kind_holiday() },
			{ value: 'cancelled', label: m.kind_cancelled() },
			{ value: 'rescheduled', label: m.kind_rescheduled() },
			{ value: 'special', label: m.kind_special() }
		]}
		radio={(value: string) => f.kind.as('radio', value, value === 'holiday')}
	/>

	<Field.Group>
		<Field.Field data-invalid={f.date.issues() ? true : undefined}>
			<Field.Label for="date">{m.calendar_date()}</Field.Label>
			<Input id="date" min={data.today} {...f.date.as('date', data.today)} />
			<Field.Error errors={f.date.issues()} />
		</Field.Field>

		{#if needsBatch}
			<Field.Field data-invalid={f.batchId.issues() ? true : undefined}>
				<Field.Label for="batchId">{m.calendar_batch()}</Field.Label>
				<NativeSelect id="batchId" class="w-full" {...f.batchId.as('select')}>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					{#each data.batches as batch (batch.id)}
						<NativeSelectOption value={batch.id}>{batch.name}</NativeSelectOption>
					{/each}
				</NativeSelect>
				<Field.Error errors={f.batchId.issues()} />
			</Field.Field>
		{/if}

		{#if needsTimes}
			<div class="grid grid-cols-2 gap-4">
				<Field.Field data-invalid={f.startTime.issues() ? true : undefined}>
					<Field.Label for="startTime">{m.batch_start()}</Field.Label>
					<Input id="startTime" {...f.startTime.as('time')} />
					<Field.Error errors={f.startTime.issues()} />
				</Field.Field>
				<Field.Field data-invalid={f.endTime.issues() ? true : undefined}>
					<Field.Label for="endTime">{m.batch_end()}</Field.Label>
					<Input id="endTime" {...f.endTime.as('time')} />
					<Field.Error errors={f.endTime.issues()} />
				</Field.Field>
			</div>
		{/if}

		<Field.Field>
			<Field.Label for="reason">{m.calendar_reason()}</Field.Label>
			<Input id="reason" {...f.reason.as('text')} />
		</Field.Field>
	</Field.Group>

	<SaveBar
		pending={addException.pending > 0}
		issues={f.allIssues()?.filter((i) => !i.path?.length)}
	/>
</form>
