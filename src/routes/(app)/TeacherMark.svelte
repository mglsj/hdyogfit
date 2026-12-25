<script lang="ts">
	import SelectMenu from '#lib/components/app/SelectMenu.svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { setClassTeacher, type getClassTeachers } from './teachers.remote';

	type Day = Awaited<ReturnType<typeof getClassTeachers>>;
	type Status = 'present' | 'absent' | null;

	/** For owners: whether one class's teacher came, or will be away, and who takes it instead. */
	let {
		day,
		ahead,
		class: c,
		teacher,
		people,
		calendarOf,
		wide = false,
		onproblem,
		onsaved
	}: {
		day: string;
		/** A day still to come: only leave can be marked. */
		ahead: boolean;
		class: Day['classes'][number];
		teacher: { userId: string; name: string };
		/** Who could take the class instead. */
		people: Day['standIns'];
		/** The teacher whose month is on screen, to show the change there too. */
		calendarOf?: string;
		/** Answers share the full width, as in a drawer. */
		wide?: boolean;
		onproblem: (message: string | null) => void;
		onsaved?: (status: Status) => void;
	} = $props();

	let saving = $state(false);

	/** Without `standInUserId`, whoever was chosen to take the class stays, also from another phone. */
	async function save(value: string, standInUserId?: string | null) {
		saving = true;
		onproblem(null);
		try {
			// Tapping the chosen answer again takes it back.
			const status = value === 'present' || value === 'absent' ? value : null;
			await setClassTeacher({ batchId: c.batchId, date: day, status, standInUserId, calendarOf });
			onsaved?.(status);
		} catch (e) {
			onproblem((e as { body?: { message?: string } }).body?.message ?? m.something_wrong());
		} finally {
			saving = false;
		}
	}

	/** Anyone but the class's own teacher, and whoever is chosen now even if they have left. */
	const standIns = $derived.by(() => {
		const others = people.filter((p) => p.userId !== teacher.userId);
		const chosen = c.standIn;
		if (chosen && !others.some((p) => p.userId === chosen.userId)) others.unshift(chosen);
		return others.map((p) => ({ value: p.userId, label: p.name }));
	});

	const answer = $derived([
		'min-h-12 px-4 text-base data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground',
		wide && 'flex-1'
	]);
</script>

<ToggleGroup.Root
	type="single"
	variant="outline"
	spacing={2}
	class={wide ? 'w-full' : undefined}
	aria-label={`${c.batchName}: ${teacher.name}`}
	disabled={saving}
	bind:value={() => c.status ?? '', (value: string) => void save(value)}
>
	{#if ahead}
		<ToggleGroup.Item value="absent" class={answer}>{m.teacher_on_leave()}</ToggleGroup.Item>
	{:else}
		<ToggleGroup.Item value="present" class={answer}>{m.attcal_came()}</ToggleGroup.Item>
		<ToggleGroup.Item value="absent" class={answer}>{m.attcal_missed()}</ToggleGroup.Item>
	{/if}
</ToggleGroup.Root>
{#if c.status === 'absent'}
	<Field.Field class="basis-full">
		<Field.Label for="stand-in-{c.batchId}">{m.teacher_stand_in()}</Field.Label>
		<SelectMenu
			id="stand-in-{c.batchId}"
			disabled={saving}
			value={c.standIn?.userId ?? ''}
			onselect={(userId: string) => save('absent', userId || null)}
			empty={m.teacher_stand_in_none()}
			options={standIns}
		/>
		<Field.Description>{m.teacher_stand_in_hint()}</Field.Description>
	</Field.Field>
{/if}
