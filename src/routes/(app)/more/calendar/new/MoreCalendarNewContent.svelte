<script lang="ts">
	import { studioToday } from '#lib/domain/calendar.ts';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { kindLabel, optionsOf, setField } from '#lib/components/app/labels.ts';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { addException, getCalendar } from '../../schedule.remote';

	const today = studioToday();
	const calendar = getCalendar();
	const f = addException.fields;
	const kind = $derived(f.kind.value() ?? 'holiday');
	const needsBatch = $derived(kind !== 'holiday');
	const moving = $derived(kind === 'moved');
	const needsTimes = $derived(kind === 'rescheduled' || kind === 'special' || moving);
</script>

<form {...addException} class="flex flex-col gap-6" novalidate>
	<ChoiceCards
		errors={f.kind.issues()}
		legend={m.calendar_kind()}
		columns={1}
		options={optionsOf(kindLabel)}
		onselect={setField(f.kind)}
		radio={(value: string) => f.kind.as('radio', value, value === 'holiday')}
	/>

	<Field.Group>
		<Field.Field data-invalid={f.date.issues() ? true : undefined}>
			<Field.Label for="date">{moving ? m.calendar_move_from() : m.calendar_date()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="date"
				aria-describedby={f.date.issues() ? 'date-error' : undefined}
				min={moving ? undefined : today}
				{...f.date.as('date', today)}
			/>
			<Field.Error id="date-error" errors={f.date.issues()} />
		</Field.Field>

		{#if moving}
			<Field.Field data-invalid={f.toDate.issues() ? true : undefined}>
				<Field.Label for="toDate">{m.calendar_move_to()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="toDate"
					aria-describedby={f.toDate.issues() ? 'toDate-error' : undefined}
					min={today}
					{...f.toDate.as('date')}
				/>
				<Field.Error id="toDate-error" errors={f.toDate.issues()} />
			</Field.Field>
		{/if}

		{#if needsBatch}
			<Field.Field data-invalid={f.batchId.issues() ? true : undefined}>
				<Field.Label for="batchId">{m.calendar_batch()}</Field.Label>
				<NativeSelect
					autocomplete="off"
					id="batchId"
					aria-describedby={f.batchId.issues() ? 'batchId-error' : undefined}
					class="w-full"
					{...f.batchId.as('select')}
				>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					{#each calendar.current?.batches ?? [] as batch (batch.id)}
						<NativeSelectOption value={batch.id}>{batch.name}</NativeSelectOption>
					{/each}
				</NativeSelect>
				<LoadProblem of={calendar} />
				<Field.Error id="batchId-error" errors={f.batchId.issues()} />
			</Field.Field>
		{/if}

		{#if needsTimes}
			<div class="paired-grid grid gap-4">
				<Field.Field data-invalid={f.startTime.issues() ? true : undefined}>
					<Field.Label for="startTime">{m.batch_start()}</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="next"
						id="startTime"
						aria-describedby={f.startTime.issues() ? 'startTime-error' : undefined}
						{...f.startTime.as('time')}
					/>
					<Field.Error id="startTime-error" errors={f.startTime.issues()} />
				</Field.Field>
				<Field.Field data-invalid={f.endTime.issues() ? true : undefined}>
					<Field.Label for="endTime">{m.batch_end()}</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="done"
						id="endTime"
						aria-describedby={f.endTime.issues() ? 'endTime-error' : undefined}
						{...f.endTime.as('time')}
					/>
					<Field.Error id="endTime-error" errors={f.endTime.issues()} />
				</Field.Field>
			</div>
			{#if moving}<Field.Description>{m.calendar_move_time()}</Field.Description>{/if}
		{/if}

		<Field.Field>
			<Field.Label for="reason">{m.calendar_reason()}</Field.Label>
			<Textarea
				autocomplete="off"
				enterkeyhint="done"
				id="reason"
				aria-describedby={f.reason.issues() ? 'reason-error' : undefined}
				{...f.reason.as('text')}
			/>
			<Field.Error id="reason-error" errors={f.reason.issues()} />
		</Field.Field>
	</Field.Group>

	<SaveBar
		pending={addException.pending > 0}
		issues={f.allIssues()?.filter((i) => !i.path?.length)}
	/>
</form>
