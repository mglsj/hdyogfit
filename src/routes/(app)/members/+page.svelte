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
				<UserPlus aria-hidden="true" data-icon="inline-start" />
				{m.member_add()}
			</Button>
		{/if}
	{/snippet}
</PageHeader>

<search class="relative mb-4">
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
		placeholder={m.members_search()}
		aria-label={m.members_search()}
		bind:value={search}
		class="pl-10"
	/>
</search>

<div class="flex flex-col gap-2 pb-20 md:pb-0">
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
		class="add-member fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(var(--nav-space)+1rem)] z-30 max-w-[calc(100%-2rem)] rounded-full shadow-lg md:hidden"
		aria-label={m.member_add()}
	>
		<UserPlus aria-hidden="true" data-icon="inline-start" />
		{m.member_add()}
	</Button>
{/if}
