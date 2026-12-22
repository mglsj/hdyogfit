<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import { changeText } from '#lib/components/app/schedule-text.ts';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Cake from '@lucide/svelte/icons/cake';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ClassLink from '#lib/components/app/ClassLink.svelte';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate, formatDayMonth } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getHome } from './home.remote';
	import OwnerAttention from './OwnerAttention.svelte';

	let { owner }: { owner: boolean } = $props();

	const birthdayLabel = (days: number) =>
		days === 0
			? m.birthday_today()
			: days === 1
				? m.birthday_tomorrow()
				: m.birthday_in_days({ days });
</script>

{#if owner}
	<Button href="/members/new" size="xl" class="mb-6 w-full">
		<UserPlus aria-hidden="true" data-icon="inline-start" />
		{m.home_add_member()}
	</Button>
{/if}

<PageBoundary>
	{#snippet skeleton()}
		<Section title={m.home_today()}><RowSkeleton count={2} note /></Section>
		<Section title={m.home_birthdays()}><RowSkeleton count={2} avatar amount /></Section>
	{/snippet}
	{@const staff = await getHome()}

	{#if owner}<OwnerAttention />{/if}

	{#if staff.kind === 'staff'}
		{#each staff.notices as notice (notice.id)}
			<Alert.Root role="note" class="mb-4 items-start p-4 text-base">
				<Megaphone aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-primary" />
				<div class="min-w-0">
					<Alert.Title>{notice.title}</Alert.Title>
					{#if notice.body}<Alert.Description class="text-base whitespace-pre-line">
							{notice.body}
						</Alert.Description>{/if}
				</div>
			</Alert.Root>
		{/each}

		<Section title={m.home_today()}>
			{#each staff.classes as session (session.batchId)}
				<ClassLink {session} memberCount={session.memberCount} />
			{:else}
				<Empty.Root class="border p-4">
					<Empty.Header>
						<Empty.Description class="text-base">{m.home_no_classes()}</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{/each}
		</Section>

		{#if staff.calendarChanges.length}
			<Section title={m.home_calendar()}>
				{#each staff.calendarChanges as c (c.id)}
					<Alert.Root role="note" class="items-start p-4 text-base">
						<CalendarX aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-muted-foreground" />
						<div>
							<p class="font-medium">{formatDate(c.date, { weekday: 'long', year: undefined })}</p>
							<p>{c.batchName ?? m.home_whole_studio()} · {changeText(c)}</p>
							{#if c.reason}<p class="text-sm text-muted-foreground">{c.reason}</p>{/if}
						</div>
					</Alert.Root>
				{/each}
			</Section>
		{/if}

		<Section title={m.home_birthdays()}>
			{#each staff.birthdays as member (member.id)}
				<MemberRow {member} link={owner} detail={formatDayMonth(`2000-${member.birthday}`)}>
					{#snippet trailing()}
						<Badge variant={member.inDays === 0 ? 'default' : 'secondary'}>
							<Cake aria-hidden="true" />
							{birthdayLabel(member.inDays)}
						</Badge>
					{/snippet}
				</MemberRow>
			{:else}
				<Empty.Root class="border p-4">
					<Empty.Header>
						<Empty.Description class="text-base">{m.home_no_birthdays()}</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{/each}
		</Section>

		{#if staff.returning.length}
			<Section title={m.home_returning()}>
				{#each staff.returning as member (member.id)}
					<MemberRow
						{member}
						link={owner}
						detail={m.home_back_after({
							date: formatDate(member.backOn, { year: undefined }),
							last: formatDate(member.lastBefore)
						})}
					/>
				{/each}
			</Section>
		{/if}

		{#if staff.newMembers.length}
			<Section title={m.home_new_members()}>
				{#each staff.newMembers as member (member.id)}
					<MemberRow
						{member}
						link={owner}
						detail={m.joined_on({ date: formatDate(member.joinedOn) })}
					/>
				{/each}
			</Section>
		{/if}

		{#if staff.categoryReview.length}
			<Section title={m.home_review()}>
				<p class="text-sm text-muted-foreground">{m.home_review_hint()}</p>
				{#each staff.categoryReview as member (member.id)}
					<MemberRow {member} detail={member.batchName} />
				{/each}
			</Section>
		{/if}
	{/if}
</PageBoundary>
