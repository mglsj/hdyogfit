<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import Search from '@lucide/svelte/icons/search';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { beforeNavigate, goto, snapshot } from '$app/navigation';
	import { page } from '$app/state';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Check from '@lucide/svelte/icons/check';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Toggle } from '#lib/components/ui/toggle/index.js';
	import { categoryLabel, genderLabel, optionsOf } from '#lib/components/app/labels.ts';
	import { getMemberBatches, getMembers } from './members.remote';
	import type { PageProps } from './$types';

	let { data }: Pick<PageProps, 'data'> = $props();
	const params = $derived(page.url.searchParams);
	// Filter only after a pause. Back also restores text typed immediately before
	// opening a result, without starting a second navigation inside beforeNavigate.
	let term = $derived(page.url.searchParams.get('search') ?? '');
	// The input must stay editable while a previous URL change is settling.
	let search = $state(page.url.searchParams.get('search') ?? '');
	snapshot({
		id: 'members-search',
		capture: () => search,
		restore: (value: string) => {
			term = value;
			search = value;
		}
	});
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	function onSearch() {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => update({}), 300);
	}
	beforeNavigate(() => clearTimeout(searchTimer));
	const statuses = optionsOf({ active: m.members_active, inactive: m.status_inactive });
	const genders = optionsOf(genderLabel);
	const categories = optionsOf(categoryLabel);
	const status = $derived(params.get('status') === 'inactive' ? 'inactive' : 'active');
	// Read straight from the address, so the list and the batch names load side by side.
	const batchId = $derived(params.get('batch')?.match(/^[0-9a-f-]{36}$/i)?.[0]);
	const category = $derived(categories.find((c) => c.value === params.get('category')));
	const gender = $derived(genders.find((g) => g.value === params.get('gender')));
	const due = $derived(params.get('due') === '1');
	const membersQuery = $derived(
		getMembers({
			search: term.trim() || undefined,
			status,
			batchId,
			category: category?.value,
			gender: gender?.value,
			due
		})
	);
	const owner = $derived(data.role === 'owner');
	const batchesQuery = $derived(owner ? getMemberBatches() : null);
	const batches = $derived(batchesQuery?.current ?? []);
	const batch = $derived(batches.find((b) => b.id === batchId));
	const count = (n: number) => (n === 1 ? m.members_one() : m.members_count({ count: n }));
	// Tapping a filter answers at once with a fresh outline; typing keeps the last list.
	const filters = $derived(
		[status, batchId, category?.value, gender?.value, due].map(String).join(' ')
	);
	/** Teachers search their own batches by name; phone numbers are for owners. */
	const searchLabel = $derived(owner ? m.members_search() : m.members_search_name());
	let open = $state(false);

	type FilterKey = 'status' | 'batch' | 'category' | 'gender';
	function update(changes: Partial<Record<FilterKey | 'due', string>>) {
		const url = new URL(page.url.href);
		for (const [key, value] of Object.entries({ ...changes, search: search.trim() })) {
			if (value) url.searchParams.set(key, value);
			else url.searchParams.delete(key);
		}
		void goto(url, { replace: true, reset: false });
	}
</script>

<search class="relative mb-4" aria-busy={membersQuery.loading}>
	<Search
		aria-hidden="true"
		class="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
	/>
	<Input
		name="search"
		autocomplete="off"
		inputmode="search"
		spellcheck={false}
		autocapitalize="none"
		autocorrect="off"
		enterkeyhint="search"
		type="search"
		placeholder={searchLabel}
		aria-label={searchLabel}
		bind:value={search}
		oninput={onSearch}
		class="min-h-12 pl-10"
	/>
</search>

{#snippet choices(
	key: FilterKey,
	title: string,
	value: string,
	options: { value: string; label: string }[],
	compact = false
)}
	<div class={compact ? 'shrink-0' : 'flex max-w-full flex-col gap-2'}>
		{#if !compact}<h3 class="font-medium">{title}</h3>{/if}
		<ToggleGroup.Root
			type="single"
			aria-label={title}
			variant="outline"
			spacing={2}
			class={compact ? undefined : 'max-w-full flex-wrap'}
			{value}
			onValueChange={(next: string) => update({ [key]: key === 'status' && !next ? value : next })}
		>
			{#each options as option (option.value)}
				<ToggleGroup.Item
					value={option.value}
					class="h-auto min-h-12 max-w-full min-w-12 rounded-full px-3 wrap-anywhere whitespace-normal"
				>
					{#if value === option.value}<Check aria-hidden="true" />{/if}
					{option.label}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	</div>
{/snippet}

{#snippet dueChip()}
	<Toggle
		variant="outline"
		class="min-h-12 shrink-0 rounded-full px-3"
		pressed={due}
		onPressedChange={(pressed) => update({ due: pressed ? '1' : '' })}
	>
		{#if due}<Check aria-hidden="true" />{/if}{m.members_due()}
	</Toggle>
{/snippet}

{#if owner}
	<div class="flex items-center gap-2">
		<Sheet.Root bind:open>
			<Sheet.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="min-h-12 shrink-0 rounded-full px-3">
						<SlidersHorizontal aria-hidden="true" data-icon="inline-start" />{m.members_filters()}
					</Button>
				{/snippet}
			</Sheet.Trigger>
			<Sheet.Content side="bottom" showCloseButton={false} class="max-h-[90dvh] rounded-t-xl">
				<Sheet.Header>
					<Sheet.Title>{m.members_filters()}</Sheet.Title>
					<Sheet.Description aria-live="polite">
						{membersQuery.current ? count(membersQuery.current.length) : m.loading()}
					</Sheet.Description>
				</Sheet.Header>
				<div class="flex flex-col items-start gap-5 overflow-y-auto px-4 py-1">
					{@render choices('status', m.col_status(), status, statuses)}
					{@render choices('batch', m.col_batch(), batchId ?? '', [
						{ value: '', label: m.filter_all() },
						...batches.map((b) => ({ value: b.id, label: b.name }))
					])}
					{@render choices('category', m.form_category(), category?.value ?? '', [
						{ value: '', label: m.filter_all() },
						...categories
					])}
					{@render choices('gender', m.form_gender(), gender?.value ?? '', [
						{ value: '', label: m.filter_all() },
						...genders
					])}
					{@render dueChip()}
				</div>
				<Sheet.Footer class="flex-row flex-wrap pb-[max(1rem,env(safe-area-inset-bottom))]">
					<Button
						variant="outline"
						class="min-h-12 flex-1"
						onclick={() => update({ status: '', batch: '', category: '', gender: '', due: '' })}
					>
						{m.members_reset()}
					</Button>
					<Button class="min-h-12 flex-1" onclick={() => (open = false)}>{m.members_show()}</Button>
				</Sheet.Footer>
			</Sheet.Content>
		</Sheet.Root>
		<!-- One row to swipe; it runs to the screen edge so the cut-off chip shows there is more. -->
		<div
			class="no-scrollbar flex min-w-0 gap-2 overflow-x-auto p-1 max-md:-mr-[min(4vw,1rem)] max-md:pr-[min(4vw,1rem)]"
		>
			{@render choices('status', m.col_status(), status, statuses, true)}
			{#each [{ key: 'batch', label: batch?.name }, { key: 'category', label: category?.label }, { key: 'gender', label: gender?.label }] as chip (chip.key)}
				{#if chip.label}
					<Toggle
						variant="outline"
						pressed
						class="min-h-12 shrink-0 rounded-full px-3"
						onPressedChange={() => update({ [chip.key]: '' })}
					>
						<Check aria-hidden="true" />{chip.label}
					</Toggle>
				{/if}
			{/each}
			{@render dueChip()}
			<Button href="/members/missing" variant="outline" class="min-h-12 shrink-0 rounded-full px-3">
				{m.missing_title()}
			</Button>
		</div>
	</div>
	{#if batchesQuery}<LoadProblem of={batchesQuery} />{/if}
{:else}
	{@render choices('status', m.col_status(), status, statuses, true)}
{/if}

<PageBoundary key={filters}>
	{#snippet skeleton()}
		<p class="my-3 text-sm text-muted-foreground">{m.loading()}</p>
		<div class="flex flex-col gap-2 pb-20 md:pb-0"><RowSkeleton count={8} avatar /></div>
	{/snippet}
	{@const members = await membersQuery}
	<p aria-live="polite" class="my-3 text-sm text-muted-foreground">{count(members.length)}</p>

	<div class="flex flex-col gap-2 pb-20 md:pb-0">
		{#each members as member (member.id)}
			<MemberRow {member} detail={member.batchName} />
		{:else}
			<Empty.Root class="border">
				<Empty.Header>
					<Empty.Title>{m.members_no_match()}</Empty.Title>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</div>
</PageBoundary>

{#if owner}
	<!-- Phones: always-visible add button, above the bottom bar -->
	<Button
		href="/members/new"
		size="xl"
		class="add-member fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(var(--nav-space)+1rem)] z-30 max-w-[calc(100%-2rem)] rounded-full shadow-lg md:hidden"
		aria-label={m.member_add()}
	>
		<UserPlus aria-hidden="true" data-icon="inline-start" />
		{m.member_add()}
	</Button>
{/if}
