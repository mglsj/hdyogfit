<script lang="ts">
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getHome } from './home.remote';
	import MoneyDashboard from './MoneyDashboard.svelte';
	import StudioDashboard from './StudioDashboard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const home = $derived(await getHome());

	// Owners switch between the studio and money views; they start on the one they chose.
	// svelte-ignore state_referenced_locally
	let view = $state(data.defaultDashboard === 'finance' ? 'finance' : 'studio');
</script>

<header class="mb-6">
	<p class="text-muted-foreground">
		{formatDate(home.today, { weekday: 'long', year: undefined })}
	</p>
	<h1 class="text-2xl font-semibold">{m.home_greeting({ name: data.displayName })}</h1>
</header>

{#if home.kind === 'client'}
	<Section title={m.home_family()}>
		{#each home.members as member (member.id)}
			<MemberRow {member} detail={member.batchName} />
		{:else}
			<Empty.Root class="border">
				<Empty.Description>{m.home_family_empty()}</Empty.Description>
			</Empty.Root>
		{/each}
	</Section>
{:else if data.role === 'owner'}
	<Tabs.Root bind:value={view}>
		<Tabs.List class="mb-6 grid h-12 w-full grid-cols-2">
			<Tabs.Trigger value="studio" class="text-base">{m.dashboard_studio()}</Tabs.Trigger>
			<Tabs.Trigger value="finance" class="text-base">{m.dashboard_finance()}</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="studio"><StudioDashboard staff={home} owner /></Tabs.Content>
		<Tabs.Content value="finance"><MoneyDashboard /></Tabs.Content>
	</Tabs.Root>
{:else}
	<StudioDashboard staff={home} owner={false} />
{/if}
