<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import SelectMenu from '#lib/components/app/SelectMenu.svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getClassTeachers, setClassTeacher } from '../teachers.remote';

	/** For owners: whether each class's teacher came, or will be away, and who takes it instead. */
	let { day, ahead }: { day: string; ahead: boolean } = $props();

	type Class = Awaited<ReturnType<typeof getClassTeachers>>['classes'][number];
	/** Classes being saved: each waits for its own answer. */
	const saving = new SvelteSet<string>();
	let problem = $state<string | null>(null);

	async function save(batchId: string, value: string, standInUserId: string | null = null) {
		saving.add(batchId);
		problem = null;
		try {
			// Tapping the chosen answer again takes it back.
			const status = value === 'present' || value === 'absent' ? value : null;
			await setClassTeacher({ batchId, date: day, status, standInUserId });
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			saving.delete(batchId);
		}
	}

	type Person = { userId: string; name: string };
	/** Anyone but the class's own teacher, and whoever is chosen now even if they have left. */
	function standInsFor(c: Class, people: Person[]) {
		const others = people.filter((p) => p.userId !== c.teacher?.userId);
		const chosen = c.standIn;
		if (chosen && !others.some((p) => p.userId === chosen.userId)) others.unshift(chosen);
		return others.map((p) => ({ value: p.userId, label: p.name }));
	}

	const answer =
		'min-h-12 px-4 text-base data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground';
	const stateOf = (c: Class) =>
		c.status === 'present'
			? m.attcal_came()
			: c.status === 'absent'
				? ahead
					? m.teacher_on_leave()
					: m.attcal_missed()
				: ahead
					? null
					: m.attcal_not_marked();
</script>

<PageBoundary key={day}>
	{#snippet skeleton()}
		<div class="mt-6">
			<Section title={m.teachers_title()}><RowSkeleton count={2} amount /></Section>
		</div>
	{/snippet}
	{@const list = await getClassTeachers(day)}
	{#if list.classes.length}
		<div class="mt-6">
			<Section title={m.teachers_title()}>
				{#if problem}
					<Alert.Root variant="destructive">
						<Alert.Description class="text-base">{problem}</Alert.Description>
					</Alert.Root>
				{/if}
				{#each list.classes as c (c.batchId)}
					<Item.Root variant="outline" class="bg-card">
						<Item.Content class="min-w-32">
							<Item.Title class="text-base">{c.batchName}</Item.Title>
							<Item.Description>
								{#if c.teacher}
									<a href="/work/{c.teacher.userId}" class="underline-offset-4 hover:underline">
										{c.teacher.name}
									</a>{#if stateOf(c)}&nbsp;· {stateOf(c)}{/if}
								{:else}
									{m.batch_no_instructor()}
								{/if}
							</Item.Description>
						</Item.Content>
						{#if c.teacher}
							<ToggleGroup.Root
								type="single"
								variant="outline"
								spacing={2}
								aria-label={`${c.batchName}: ${c.teacher.name}`}
								disabled={saving.has(c.batchId)}
								bind:value={() => c.status ?? '', (value: string) => void save(c.batchId, value)}
							>
								{#if ahead}
									<ToggleGroup.Item value="absent" class={answer}>
										{m.teacher_on_leave()}
									</ToggleGroup.Item>
								{:else}
									<ToggleGroup.Item value="present" class={answer}>
										{m.attcal_came()}
									</ToggleGroup.Item>
									<ToggleGroup.Item value="absent" class={answer}>
										{m.attcal_missed()}
									</ToggleGroup.Item>
								{/if}
							</ToggleGroup.Root>
						{:else}
							<Button href="/more/batches/{c.batchId}" variant="outline" size="lg">
								{m.choose()}
							</Button>
						{/if}
						{#if c.status === 'absent'}
							<Field.Field class="basis-full">
								<Field.Label for="stand-in-{c.batchId}">{m.teacher_stand_in()}</Field.Label>
								<SelectMenu
									id="stand-in-{c.batchId}"
									disabled={saving.has(c.batchId)}
									value={c.standIn?.userId ?? ''}
									onselect={(userId: string) => save(c.batchId, 'absent', userId || null)}
									empty={m.teacher_stand_in_none()}
									options={standInsFor(c, list.standIns)}
								/>
								<Field.Description>{m.teacher_stand_in_hint()}</Field.Description>
							</Field.Field>
						{/if}
					</Item.Root>
				{/each}
			</Section>
		</div>
	{:else if ahead}
		<Empty.Root class="border p-4">
			<Empty.Header>
				<Empty.Description class="text-base">{m.attendance_no_classes_day()}</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/if}
</PageBoundary>
