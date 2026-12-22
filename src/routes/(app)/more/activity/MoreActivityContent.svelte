<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ActivityLog from './ActivityLog.svelte';
	import { getPeople } from './activity.remote';
	import { areas, type Area } from './areas.ts';

	const people = getPeople();
	const requestedPerson = $derived(page.url.searchParams.get('who'));
	const area = $derived(
		(Object.keys(areas) as Area[]).find((key) => key === page.url.searchParams.get('area'))
	);

	function filter(key: string, value: string) {
		const url = new URL(page.url.href);
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
		void goto(url, { replace: true, reset: false });
	}
</script>

<div class="flex flex-col gap-4">
	<NativeSelect.Root
		aria-label={m.activity_who()}
		class="w-full"
		value={requestedPerson ?? ''}
		onchange={(event: Event & { currentTarget: HTMLSelectElement }) =>
			filter('who', event.currentTarget.value)}
	>
		<NativeSelect.Option value="">{m.activity_everyone()}</NativeSelect.Option>
		{#each people.current ?? [] as person (person.userId)}
			<NativeSelect.Option value={person.userId}>{person.name}</NativeSelect.Option>
		{/each}
	</NativeSelect.Root>
	<ToggleGroup.Root
		aria-label={m.activity_area()}
		type="single"
		variant="outline"
		spacing={2}
		class="flex-wrap"
		value={area ?? 'all'}
		onValueChange={(value: string) => filter('area', value === 'all' ? '' : value)}
	>
		<ToggleGroup.Item value="all">{m.activity_all()}</ToggleGroup.Item>
		{#each Object.entries(areas) as [key, label] (key)}
			<ToggleGroup.Item value={key}>{label()}</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>

	<LoadProblem of={people} />
	<PageBoundary key={`${requestedPerson}:${area}`}>
		{#snippet skeleton()}
			<h2 class="font-semibold">{m.activity_today()}</h2>
			<RowSkeleton count={6} />
		{/snippet}
		<ActivityLog {requestedPerson} {area} />
	</PageBoundary>
</div>
