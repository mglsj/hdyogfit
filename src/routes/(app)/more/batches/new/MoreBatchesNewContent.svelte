<script lang="ts">
	import { studioToday } from '#lib/domain/calendar.ts';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { eligibilityLabel, optionsOf, setField } from '#lib/components/app/labels.ts';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import WeekdayPicker from '#lib/components/app/WeekdayPicker.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { addBatch, getBatches } from '../../schedule.remote';

	const today = studioToday();
	const batches = getBatches();
	const f = addBatch.fields;
	const MON_SAT = ['1', '2', '3', '4', '5', '6'];
</script>

<form {...addBatch} class="flex flex-col gap-6" novalidate>
	<Field.Group>
		<Field.Field data-invalid={f.name.issues() ? true : undefined}>
			<Field.Label for="name">{m.batch_name()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="next"
				id="name"
				aria-describedby={f.name.issues() ? 'name-error' : undefined}
				{...f.name.as('text')}
			/>
			<Field.Error id="name-error" errors={f.name.issues()} />
		</Field.Field>
		<WeekdayPicker
			errors={f.weekdays.issues()}
			legend={m.batch_days()}
			onchange={setField(f.weekdays)}
			checkbox={(d: string) => f.weekdays.as('checkbox', d, MON_SAT.includes(d))}
		/>
		<div class="paired-grid grid gap-4">
			<Field.Field>
				<Field.Label for="startTime">{m.batch_start()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id="startTime"
					aria-describedby={f.startTime.issues() ? 'startTime-error' : undefined}
					{...f.startTime.as('time', '17:00')}
				/>
				<Field.Error id="startTime-error" errors={f.startTime.issues()} />
			</Field.Field>
			<Field.Field data-invalid={f.endTime.issues() ? true : undefined}>
				<Field.Label for="endTime">{m.batch_end()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id="endTime"
					aria-describedby={f.endTime.issues() ? 'endTime-error' : undefined}
					{...f.endTime.as('time', '18:00')}
				/>
				<Field.Error id="endTime-error" errors={f.endTime.issues()} />
			</Field.Field>
		</div>
		<Field.Field>
			<Field.Label for="activeFrom">{m.batch_starts_on()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="next"
				id="activeFrom"
				aria-describedby={f.activeFrom.issues() ? 'activeFrom-error' : undefined}
				{...f.activeFrom.as('date', today)}
			/>
			<Field.Error id="activeFrom-error" errors={f.activeFrom.issues()} />
		</Field.Field>
		<ChoiceCards
			errors={f.eligibility.issues()}
			legend={m.batch_eligibility()}
			columns={1}
			options={optionsOf(eligibilityLabel)}
			onselect={setField(f.eligibility)}
			radio={(value: string) => f.eligibility.as('radio', value, value === 'all')}
		/>
		<Field.Field>
			<Field.Label for="instructorUserId">{m.batch_instructor()}</Field.Label>
			<NativeSelect
				autocomplete="off"
				id="instructorUserId"
				aria-describedby={f.instructorUserId.issues() ? 'instructorUserId-error' : undefined}
				class="w-full"
				{...f.instructorUserId.as('select')}
			>
				<NativeSelectOption value="">{m.batch_no_instructor()}</NativeSelectOption>
				{#each batches.current?.teachers ?? [] as teacher (teacher.userId)}
					<NativeSelectOption value={teacher.userId}>{teacher.displayName}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<LoadProblem of={batches} />
			<Field.Error id="instructorUserId-error" errors={f.instructorUserId.issues()} />
		</Field.Field>
		<Field.Field data-invalid={f.capacity.issues() ? true : undefined}>
			<Field.Label for="capacity">
				{m.batch_capacity()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="capacity"
				aria-describedby={f.capacity.issues() ? 'capacity-hint capacity-error' : 'capacity-hint'}
				inputmode="numeric"
				{...f.capacity.as('text')}
			/>
			<Field.Description id="capacity-hint">{m.batch_capacity_hint()}</Field.Description>
			<Field.Error id="capacity-error" errors={f.capacity.issues()} />
		</Field.Field>
	</Field.Group>
	<SaveBar pending={addBatch.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
</form>
