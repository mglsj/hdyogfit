<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import UserCheck from '@lucide/svelte/icons/user-check';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import {
		categoryLabel,
		checkLabel,
		missingLabel,
		optionsOf
	} from '#lib/components/app/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { getMissingDetails } from '../members.remote';

	const statuses = optionsOf({ active: m.members_active, inactive: m.status_inactive });
	const details = [
		{ value: 'wrong', label: m.check_wrong() },
		{ value: 'is_member', label: m.check_members() },
		...optionsOf(missingLabel)
	];
	const status = $derived(
		page.url.searchParams.get('status') === 'inactive' ? 'inactive' : 'active'
	);
	const detail = $derived(details.find((d) => d.value === page.url.searchParams.get('detail')));
	const people = $derived(getMissingDetails({ status }));

	function show(key: 'status' | 'detail', value: string) {
		const url = new URL(page.url.href);
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
		void goto(url, { replace: true, reset: false });
	}
	type Person = Awaited<ReturnType<typeof getMissingDetails>>[number];
	function matches(person: Person, value: string) {
		if (value === 'wrong') return person.checks.some((c) => c.code !== 'is_member');
		if (value === 'is_member') return person.checks.some((c) => c.code === 'is_member');
		return person.missing.some((missing) => missing === value);
	}
	const count = (n: number) => (n === 1 ? m.members_one() : m.members_count({ count: n }));
	/** How many people lack each thing, once the list is here. */
	const total = (value: string) => people.current?.filter((p) => matches(p, value)).length;
</script>

{#snippet choices(
	key: 'status' | 'detail',
	title: string,
	value: string,
	options: { value: string; label: string; count?: number }[]
)}
	<ToggleGroup.Root
		type="single"
		aria-label={title}
		variant="outline"
		spacing={2}
		class="max-w-full flex-wrap"
		{value}
		onValueChange={(next: string) => show(key, key === 'status' && !next ? value : next)}
	>
		{#each options as option (option.value)}
			<ToggleGroup.Item value={option.value} class="min-h-12 min-w-12 rounded-full px-3">
				{option.label}
				{#if option.count !== undefined}
					<span class="text-muted-foreground tabular-nums">{option.count}</span>
				{/if}
			</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>
{/snippet}

<p class="mb-4 text-muted-foreground">{m.missing_hint()}</p>
<div class="flex flex-col gap-3">
	{@render choices('status', m.col_status(), status, statuses)}
	{@render choices('detail', m.missing_which(), detail?.value ?? '', [
		{ value: '', label: m.filter_all() },
		...details.map((d) => ({ ...d, count: total(d.value) }))
	])}
</div>

<PageBoundary key={status}>
	{#snippet skeleton()}
		<p class="my-3 text-sm text-muted-foreground">{m.loading()}</p>
		<div class="flex flex-col gap-2"><RowSkeleton count={8} /></div>
	{/snippet}
	{@const matching = (await people).filter((p) => !detail || matches(p, detail.value))}
	<!-- What looks wrong comes first: gaps can wait, mistakes mislead. -->
	{@const shown = [
		...matching.filter((p) => p.checks.length),
		...matching.filter((p) => !p.checks.length)
	]}
	<p aria-live="polite" class="my-3 text-sm text-muted-foreground">{count(shown.length)}</p>
	<div class="flex flex-col gap-2">
		{#each shown as person (person.id)}
			<Item.Root variant="outline" class="flex-nowrap bg-card">
				{#snippet child({ props })}
					<a href="/members/{person.id}/edit" {...props}>
						<Item.Content class="min-w-0">
							<Item.Title class="text-base">{person.fullName}</Item.Title>
							{#each person.checks as check, i (i)}
								{@const Icon = check.code === 'is_member' ? UserCheck : TriangleAlert}
								<p class="flex gap-2 text-base text-pretty wrap-anywhere">
									<Icon
										aria-hidden="true"
										class={[
											'mt-1 size-4 shrink-0',
											check.code === 'is_member' ? 'text-muted-foreground' : 'text-destructive'
										]}
									/>
									{checkLabel(check)}
								</p>
							{/each}
							<Item.Description class="wrap-anywhere">
								{categoryLabel[person.category]()}
								{#if person.missing.length}
									· {m.missing_list({
										details: person.missing.map((missing) => missingLabel[missing]()).join(', ')
									})}
								{/if}
							</Item.Description>
						</Item.Content>
						<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
					</a>
				{/snippet}
			</Item.Root>
		{:else}
			<Empty.Root class="border">
				<Empty.Header><Empty.Title>{m.missing_none()}</Empty.Title></Empty.Header>
			</Empty.Root>
		{/each}
	</div>
</PageBoundary>
