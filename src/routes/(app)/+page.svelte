<script lang="ts">
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Cake from '@lucide/svelte/icons/cake';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import ClassCard from '#lib/components/app/ClassCard.svelte';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate, formatDayMonth } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getHome } from './home.remote';
	import OwnerAttention from './OwnerAttention.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const home = $derived(await getHome());

	const birthdayLabel = (days: number) =>
		days === 0
			? m.birthday_today()
			: days === 1
				? m.birthday_tomorrow()
				: m.birthday_in_days({ days });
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
{:else}
	<Button href="/members/new" size="xl" class="mb-6 w-full">
		<UserPlus data-icon="inline-start" />
		{m.home_add_member()}
	</Button>

	{#if data.role === 'owner'}<OwnerAttention />{/if}

	<Section title={m.home_today()}>
		{#each home.classes as session (session.batchId)}
			<ClassCard {session} memberCount={session.memberCount} />
		{:else}
			<p class="rounded-xl border p-4 text-muted-foreground">{m.home_no_classes()}</p>
		{/each}
	</Section>

	<Section title={m.home_birthdays()}>
		{#each home.birthdays as member (member.id)}
			<MemberRow {member} detail={formatDayMonth(member.dateOfBirth!)}>
				{#snippet trailing()}
					<Badge variant={member.inDays === 0 ? 'default' : 'secondary'}>
						<Cake />
						{birthdayLabel(member.inDays)}
					</Badge>
				{/snippet}
			</MemberRow>
		{:else}
			<p class="rounded-xl border p-4 text-muted-foreground">{m.home_no_birthdays()}</p>
		{/each}
	</Section>

	{#if home.newMembers.length}
		<Section title={m.home_new_members()}>
			{#each home.newMembers as member (member.id)}
				<MemberRow {member} detail={m.joined_on({ date: formatDate(member.joinedOn) })} />
			{/each}
		</Section>
	{/if}

	{#if home.categoryReview.length}
		<Section title={m.home_review()}>
			<p class="text-sm text-muted-foreground">{m.home_review_hint()}</p>
			{#each home.categoryReview as member (member.id)}
				<MemberRow {member} detail={member.batchName} />
			{/each}
		</Section>
	{/if}
{/if}
