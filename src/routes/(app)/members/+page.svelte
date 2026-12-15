<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getMembers } from './members.remote';
	import type { PageProps } from '../$types';

	let { data }: PageProps = $props();
	let search = $state('');
	const members = $derived(await getMembers({ search: search.trim() || undefined }));
	const canAdd = $derived(data.role !== 'client');
</script>

<PageHeader title={m.members_title()}>
	{#snippet actions()}
		{#if canAdd}
			<Button href="/members/new" class="hidden md:inline-flex" size="lg">
				<UserPlus data-icon="inline-start" />
				{m.member_add()}
			</Button>
		{/if}
	{/snippet}
</PageHeader>

<div class="relative mb-4">
	<Search
		class="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
	/>
	<Input
		type="search"
		placeholder={m.members_search()}
		aria-label={m.members_search()}
		bind:value={search}
		class="pl-10"
	/>
</div>

<div class="flex flex-col gap-2">
	{#each members as member (member.id)}
		<MemberRow {member} detail={member.batchName} />
	{:else}
		<Empty.Root class="border">
			<Empty.Header>
				<Empty.Title>{search ? m.members_no_results() : m.members_empty()}</Empty.Title>
				{#if !search}<Empty.Description>{m.members_empty_hint()}</Empty.Description>{/if}
			</Empty.Header>
		</Empty.Root>
	{/each}
</div>

{#if canAdd}
	<!-- Phones: always-visible add button, above the bottom bar -->
	<Button
		href="/members/new"
		size="xl"
		class="fixed right-4 bottom-24 z-30 rounded-full shadow-lg md:hidden"
		aria-label={m.member_add()}
	>
		<UserPlus data-icon="inline-start" />
		{m.member_add()}
	</Button>
{/if}
