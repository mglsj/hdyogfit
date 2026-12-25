<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import TeacherMark from '../TeacherMark.svelte';
	import { getClassTeachers } from '../teachers.remote';

	/** For owners: whether each class's teacher came, or will be away, and who takes it instead. */
	let { day, ahead }: { day: string; ahead: boolean } = $props();

	type Class = Awaited<ReturnType<typeof getClassTeachers>>['classes'][number];
	let problem = $state<string | null>(null);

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
									<a
										href="/work/{c.teacher.userId}"
										class="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
									>
										{c.teacher.name}
									</a>{#if stateOf(c)}&nbsp;· {stateOf(c)}{/if}
								{:else}
									{m.batch_no_instructor()}
								{/if}
							</Item.Description>
						</Item.Content>
						{#if c.teacher}
							<TeacherMark
								{day}
								{ahead}
								class={c}
								teacher={c.teacher}
								people={list.standIns}
								onproblem={(message: string | null) => (problem = message)}
							/>
						{:else}
							<Button href="/more/batches/{c.batchId}" variant="outline" size="lg">
								{m.choose()}
							</Button>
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
