<script lang="ts">
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import { changeText } from '#lib/components/app/schedule-text.ts';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Cake from '@lucide/svelte/icons/cake';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ClassCard from '#lib/components/app/ClassCard.svelte';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate, formatDayMonth } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { getHome } from './home.remote';
	import OwnerAttention from './OwnerAttention.svelte';

	type StaffHome = Extract<Awaited<ReturnType<typeof getHome>>, { kind: 'staff' }>;

	/** The studio view of Home: today's classes and the people to follow up with. */
	let { staff, owner }: { staff: StaffHome; owner: boolean } = $props();

	const birthdayLabel = (days: number) =>
		days === 0
			? m.birthday_today()
			: days === 1
				? m.birthday_tomorrow()
				: m.birthday_in_days({ days });
</script>

<Button href="/members/new" size="xl" class="mb-6 w-full">
	<UserPlus aria-hidden="true" data-icon="inline-start" />
	{m.home_add_member()}
</Button>

{#if owner}<OwnerAttention />{/if}

{#each staff.notices as notice (notice.id)}
	<div class="mb-4 flex items-start gap-3 rounded-xl border bg-card p-4">
		<Megaphone aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-primary" />
		<div class="min-w-0">
			<p class="font-medium">{notice.title}</p>
			{#if notice.body}<p class="whitespace-pre-line">{notice.body}</p>{/if}
		</div>
	</div>
{/each}

<Section title={m.home_today()}>
	{#each staff.classes as session (session.batchId)}
		<ClassCard {session} memberCount={session.memberCount} />
	{:else}
		<p class="rounded-xl border p-4 text-muted-foreground">{m.home_no_classes()}</p>
	{/each}
</Section>

{#if staff.calendarChanges.length}
	<Section title={m.home_calendar()}>
		{#each staff.calendarChanges as c (c.id)}
			<div class="flex items-start gap-3 rounded-xl border bg-card p-4">
				<CalendarX aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-muted-foreground" />
				<div>
					<p class="font-medium">{formatDate(c.date, { weekday: 'long', year: undefined })}</p>
					<p>{c.batchName ?? m.home_whole_studio()} · {changeText(c)}</p>
					{#if c.reason}<p class="text-sm text-muted-foreground">{c.reason}</p>{/if}
				</div>
			</div>
		{/each}
	</Section>
{/if}

<Section title={m.home_birthdays()}>
	{#each staff.birthdays as member (member.id)}
		<MemberRow {member} detail={formatDayMonth(member.dateOfBirth!)}>
			{#snippet trailing()}
				<Badge variant={member.inDays === 0 ? 'default' : 'secondary'}>
					<Cake aria-hidden="true" />
					{birthdayLabel(member.inDays)}
				</Badge>
			{/snippet}
		</MemberRow>
	{:else}
		<p class="rounded-xl border p-4 text-muted-foreground">{m.home_no_birthdays()}</p>
	{/each}
</Section>

{#if staff.returning.length}
	<Section title={m.home_returning()}>
		{#each staff.returning as member (member.id)}
			<MemberRow
				{member}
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
			<MemberRow {member} detail={m.joined_on({ date: formatDate(member.joinedOn) })} />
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
