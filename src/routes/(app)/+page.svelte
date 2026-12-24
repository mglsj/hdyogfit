<script lang="ts">
	import { page } from '$app/state';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { studioToday } from '#lib/domain/calendar.ts';
	import FamilyHome from './FamilyHome.svelte';
	import MoneyDashboard from './MoneyDashboard.svelte';
	import StudioDashboard from './StudioDashboard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Owners switch between the studio and money views; they start on the one they chose,
	// unless a link asks for one (a notification about a decision opens the studio view).
	const asked = page.url.searchParams.get('view');
	// svelte-ignore state_referenced_locally
	let view = $state(
		asked === 'studio' || asked === 'finance'
			? asked
			: data.defaultDashboard === 'finance'
				? 'finance'
				: 'studio'
	);
</script>

<PageHeader
	title={m.home_greeting({ name: data.displayName })}
	tabTitle={m.nav_home()}
	eyebrow={formatDate(studioToday(), { weekday: 'long', year: undefined })}
/>

{#if data.role === 'client'}
	<FamilyHome />
{:else if data.role === 'owner'}
	<Tabs.Root bind:value={view}>
		<Tabs.List class="mb-6 grid min-h-12 w-full grid-cols-2">
			<Tabs.Trigger value="studio" class="text-base">{m.dashboard_studio()}</Tabs.Trigger>
			<Tabs.Trigger value="finance" class="text-base">{m.dashboard_finance()}</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="studio"><StudioDashboard owner /></Tabs.Content>
		<Tabs.Content value="finance"><MoneyDashboard /></Tabs.Content>
	</Tabs.Root>
{:else}
	<StudioDashboard owner={false} />
{/if}
