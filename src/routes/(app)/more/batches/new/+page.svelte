<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import WeekdayPicker from '#lib/components/app/WeekdayPicker.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { addBatch, getBatches } from '../../schedule.remote';

	const data = $derived(await getBatches());
	const f = addBatch.fields;
	const MON_SAT = ['1', '2', '3', '4', '5', '6'];
</script>

<PageHeader title={m.batch_new_title()} back="/more/batches" />

<form {...addBatch} class="flex flex-col gap-6" novalidate>
	<Field.Group>
		<Field.Field data-invalid={f.name.issues() ? true : undefined}>
			<Field.Label for="name">{m.batch_name()}</Field.Label>
			<Input id="name" {...f.name.as('text')} />
			<Field.Error errors={f.name.issues()} />
		</Field.Field>
		<WeekdayPicker
			legend={m.batch_days()}
			checkbox={(d: string) => f.weekdays.as('checkbox', d, MON_SAT.includes(d))}
		/>
		<Field.Error errors={f.weekdays.issues()} />
		<div class="grid grid-cols-2 gap-4">
			<Field.Field>
				<Field.Label for="startTime">{m.batch_start()}</Field.Label>
				<Input id="startTime" {...f.startTime.as('time', '17:00')} />
			</Field.Field>
			<Field.Field data-invalid={f.endTime.issues() ? true : undefined}>
				<Field.Label for="endTime">{m.batch_end()}</Field.Label>
				<Input id="endTime" {...f.endTime.as('time', '18:00')} />
				<Field.Error errors={f.endTime.issues()} />
			</Field.Field>
		</div>
		<Field.Field>
			<Field.Label for="activeFrom">{m.batch_starts_on()}</Field.Label>
			<Input id="activeFrom" {...f.activeFrom.as('date', data.today)} />
		</Field.Field>
		<ChoiceCards
			legend={m.batch_eligibility()}
			columns={1}
			options={[
				{ value: 'all', label: m.eligibility_all() },
				{ value: 'junior', label: m.eligibility_junior() },
				{ value: 'senior', label: m.eligibility_senior() }
			]}
			radio={(value: string) => f.eligibility.as('radio', value, value === 'all')}
		/>
		<Field.Field>
			<Field.Label for="instructorUserId">{m.batch_instructor()}</Field.Label>
			<NativeSelect id="instructorUserId" class="w-full" {...f.instructorUserId.as('select')}>
				<NativeSelectOption value="">{m.batch_no_instructor()}</NativeSelectOption>
				{#each data.teachers as teacher (teacher.userId)}
					<NativeSelectOption value={teacher.userId}>{teacher.displayName}</NativeSelectOption>
				{/each}
			</NativeSelect>
		</Field.Field>
		<Field.Field data-invalid={f.capacity.issues() ? true : undefined}>
			<Field.Label for="capacity">
				{m.batch_capacity()} <span class="text-muted-foreground">({m.optional()})</span>
			</Field.Label>
			<Input id="capacity" inputmode="numeric" {...f.capacity.as('text')} />
			<Field.Description>{m.batch_capacity_hint()}</Field.Description>
		</Field.Field>
	</Field.Group>
	<SaveBar pending={addBatch.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
</form>
