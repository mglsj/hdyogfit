<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import IndianRupee from '@lucide/svelte/icons/indian-rupee';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import Section from '#lib/components/app/Section.svelte';
	import { avatarTone, categoryLabel } from '#lib/components/app/labels.ts';
	import { changeText } from '#lib/components/app/schedule-text.ts';
	import { formatDate, initials } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getPortalHome } from './my/portal.remote';

	/** A family's Home: what to know today, then each person with their plan. */
	const day = (date: string) => formatDate(date, { weekday: 'long', year: undefined });
	const plain = (date: string) => formatDate(date, { weekday: undefined });
</script>

{#snippet feesLink()}
	<Button href="/my/fees" size="xl" class="w-full">
		<IndianRupee aria-hidden="true" data-icon="inline-start" />{m.portal_fees_title()}
	</Button>
{/snippet}

<PageBoundary>
	{#snippet skeleton()}
		<Section title={m.home_family()}>
			<Card.Root size="sm" class="gap-3" aria-hidden="true">
				<Card.Content class="flex flex-col gap-3">
					<div class="flex items-center gap-3">
						<Skeleton class="size-12 rounded-full" />
						<div class="flex flex-1 flex-col gap-2">
							<Skeleton class="h-5 w-1/2" />
							<Skeleton class="h-4 w-1/3" />
						</div>
					</div>
					<Skeleton class="h-5 w-2/3" />
					<Skeleton class="h-10 w-full" />
				</Card.Content>
			</Card.Root>
		</Section>
		{@render feesLink()}
	{/snippet}
	{@const home = await getPortalHome()}

	{#if home.notices.length}
		<Section title={m.portal_for_you()}>
			{#each home.notices as notice, i (i)}
				<Alert.Root role="note" class="items-start p-4 text-base">
					{#if notice.kind === 'announcement'}
						<Megaphone aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-primary" />
						<div class="min-w-0">
							<Alert.Title>{notice.title}</Alert.Title>
							{#if notice.body}<Alert.Description class="text-base whitespace-pre-line">
									{notice.body}
								</Alert.Description>{/if}
						</div>
					{:else if notice.kind === 'dues'}
						<IndianRupee
							aria-hidden="true"
							class="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400"
						/>
						<div class="flex min-w-0 grow flex-col gap-3">
							<p class="font-medium">
								{m.portal_dues({ amount: formatRupees(notice.amount), name: notice.name })}
							</p>
							<Button href="/my/fees" size="lg">{m.portal_see_fees()}</Button>
						</div>
					{:else if notice.kind === 'renewal'}
						<CalendarClock
							aria-hidden="true"
							class="mt-0.5 size-5 shrink-0 text-muted-foreground"
						/>
						<p class="font-medium">
							{m.portal_renewal({ name: notice.fullName, date: day(notice.date) })}
						</p>
					{:else}
						<CalendarX aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-muted-foreground" />
						<div>
							<p class="font-medium">{day(notice.date)}</p>
							<p>
								{notice.batchName ?? m.home_whole_studio()} · {changeText({
									...notice,
									kind: notice.change
								})}
							</p>
							{#if notice.reason}<p class="text-sm text-muted-foreground">{notice.reason}</p>{/if}
						</div>
					{/if}
				</Alert.Root>
			{/each}
		</Section>
	{/if}

	<Section title={m.home_family()}>
		{#each home.members as member (member.id)}
			<Card.Root size="sm" class="gap-3 text-base">
				<Card.Content class="flex flex-col gap-3">
					<div class="flex items-center gap-3">
						<Avatar.Root aria-hidden="true" class="size-12">
							<Avatar.Fallback
								class="{avatarTone(member.category, member.gender)} text-base font-semibold"
							>
								{initials(member.fullName)}
							</Avatar.Fallback>
						</Avatar.Root>
						<div class="min-w-0">
							<p class="text-base font-medium">{member.fullName}</p>
							<p class="text-sm text-muted-foreground">
								{[categoryLabel[member.category](), member.batchName].filter(Boolean).join(' · ')}
							</p>
						</div>
					</div>
					<p>
						{#if member.plan}
							<span class="font-medium">
								{getLocale() === 'hi' ? member.plan.nameHi : member.plan.nameEn}
							</span>
							·
							{member.plan.validUntil
								? m.portal_valid_until({ date: plain(member.plan.validUntil) })
								: m.portal_per_class()}
						{:else}
							<span class="text-muted-foreground">{m.portal_no_plan()}</span>
						{/if}
					</p>
					<Button href="/my/attendance/{member.id}" variant="outline" size="lg">
						<CalendarCheck aria-hidden="true" data-icon="inline-start" />{m.portal_classes()}
					</Button>
				</Card.Content>
			</Card.Root>
		{:else}
			<Empty.Root class="border">
				<Empty.Description>{m.home_family_empty()}</Empty.Description>
			</Empty.Root>
		{/each}
	</Section>

	{#if home.members.length}{@render feesLink()}{/if}
</PageBoundary>
