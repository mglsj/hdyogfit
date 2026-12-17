<script lang="ts">
	import Phone from '@lucide/svelte/icons/phone';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Pencil from '@lucide/svelte/icons/pencil';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import WhatsAppShare from '#lib/components/app/WhatsAppShare.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { categoryReviewDue } from '#lib/domain/members.ts';
	import { formatDate, formatDayMonth, formatPhone, initials, whatsappLink } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { categoryLabel } from '#lib/components/app/labels.ts';
	import { changeMemberStatus, getMemberProfile } from '../members.remote';
	import PlanSection from './PlanSection.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	const profile = $derived(await getMemberProfile(params.id));
	const member = $derived(profile.member);
	const reviewDue = $derived(categoryReviewDue(member, profile.today));
	let statusPending = $state(false);

	async function toggleStatus() {
		statusPending = true;
		try {
			await changeMemberStatus({
				id: member.id,
				status: member.status === 'active' ? 'inactive' : 'active'
			});
		} finally {
			statusPending = false;
		}
	}
</script>

<PageHeader title={member.fullName} back="/members">
	{#snippet actions()}
		{#if profile.canEdit}
			<Button href="/members/{member.id}/edit" variant="outline" size="lg">
				<Pencil aria-hidden="true" data-icon="inline-start" />
				{m.edit()}
			</Button>
		{/if}
	{/snippet}
</PageHeader>

<div class="mb-6 flex flex-wrap items-center gap-4">
	<Avatar.Root aria-hidden="true" class="size-16">
		<Avatar.Fallback class="bg-accent text-xl font-semibold text-accent-foreground">
			{initials(member.fullName)}
		</Avatar.Fallback>
	</Avatar.Root>
	<div class="flex flex-wrap gap-2">
		<Badge variant="secondary" class="text-sm">
			{categoryLabel[member.category]()}
		</Badge>
		{#if member.status === 'inactive'}<Badge variant="outline" class="text-sm">
				{m.status_inactive()}
			</Badge>{/if}
	</div>
</div>

<div class="paired-grid mb-6 grid gap-3">
	<Button href="tel:{member.phone}" size="xl" variant="outline">
		<Phone aria-hidden="true" data-icon="inline-start" />
		{m.member_call()}
	</Button>
	<Button
		href={whatsappLink(member.phone)}
		target="_blank"
		rel="noopener"
		size="xl"
		variant="outline"
	>
		<MessageCircle aria-hidden="true" data-icon="inline-start" />
		{m.member_whatsapp()}
	</Button>
</div>

{#if profile.studioName}
	{@const studio = profile.studioName}
	{@const guardian = member.category === 'junior' ? member.guardians[0] : null}
	{@const phone = guardian?.guardianMember?.phone ?? guardian?.phone ?? member.phone}
	<div class="mb-6 grid gap-2 @lg:grid-cols-2">
		<WhatsAppShare
			{phone}
			label={m.wa_welcome_label()}
			build={(locale: 'en' | 'hi') => m.wa_welcome({ name: member.fullName, studio }, { locale })}
		/>
		{#if member.dateOfBirth}
			<WhatsAppShare
				{phone}
				label={m.wa_birthday_label()}
				build={(locale: 'en' | 'hi') =>
					m.wa_birthday({ name: member.fullName, studio }, { locale })}
			/>
		{/if}
	</div>
{/if}

{#if reviewDue && profile.canEdit}
	<Alert.Root class="mb-6">
		<Alert.Description>{m.member_review_due()}</Alert.Description>
	</Alert.Root>
{/if}

<Section title={m.member_batch()}>
	<dl class="grid gap-3 rounded-xl border bg-card p-4 text-base">
		<div>
			<dt class="text-sm text-muted-foreground">{m.form_phone()}</dt>
			<dd>{formatPhone(member.phone)}</dd>
		</div>
		<div>
			<dt class="text-sm text-muted-foreground">{m.member_batch()}</dt>
			<dd>{member.defaultBatch?.name ?? '—'}</dd>
		</div>
		<div>
			<dt class="text-sm text-muted-foreground">{m.form_joining()}</dt>
			<dd>{formatDate(member.joiningDate)}</dd>
		</div>
		{#if member.dateOfBirth}
			<div>
				<dt class="text-sm text-muted-foreground">{m.member_birthday()}</dt>
				<dd>{formatDayMonth(member.dateOfBirth)}</dd>
			</div>
		{/if}
		{#if member.emergencyName || member.emergencyPhone}
			<div>
				<dt class="text-sm text-muted-foreground">{m.member_emergency()}</dt>
				<dd>
					{member.emergencyName ?? ''}
					{#if member.emergencyPhone}
						<a class="underline" href="tel:{member.emergencyPhone}">
							{formatPhone(member.emergencyPhone)}
						</a>
					{/if}
				</dd>
			</div>
		{/if}
		{#if member.address}
			<div>
				<dt class="text-sm text-muted-foreground">{m.member_address()}</dt>
				<dd class="whitespace-pre-line">{member.address}</dd>
			</div>
		{/if}
	</dl>
</Section>

<Button href="/members/{member.id}/attendance" size="xl" variant="outline" class="mb-6 w-full">
	<CalendarCheck aria-hidden="true" data-icon="inline-start" />
	{m.attcal_see()}
</Button>

<PlanSection memberId={member.id} />

{#if member.guardians.length}
	<Section title={m.member_guardians()}>
		{#each member.guardians as guardian (guardian.id)}
			{@const name = guardian.guardianMember?.fullName ?? guardian.name}
			{@const phone = guardian.guardianMember?.phone ?? guardian.phone}
			<Item.Root variant="outline" class="bg-card">
				<Item.Content>
					<Item.Title class="text-base">
						{#if guardian.guardianMember}
							<a class="underline" href="/members/{guardian.guardianMember.id}">{name}</a>
						{:else}{name}{/if}
					</Item.Title>
					<Item.Description>{guardian.relation ?? ''}</Item.Description>
				</Item.Content>
				{#if phone}
					<Item.Actions>
						<Button
							href="tel:{phone}"
							variant="outline"
							size="icon-lg"
							aria-label={m.member_call()}
						>
							<Phone aria-hidden="true" />
						</Button>
					</Item.Actions>
				{/if}
			</Item.Root>
		{/each}
	</Section>
{/if}

{#if member.family}
	<Section title={m.member_family()}>
		<Item.Root variant="outline" class="bg-card">
			{#snippet child({ props })}
				<a href="/families/{member.family!.id}" {...props}>
					<Item.Content>
						<Item.Title class="text-base">
							{m.family_title({ name: member.family!.name })}
						</Item.Title>
					</Item.Content>
				</a>
			{/snippet}
		</Item.Root>
	</Section>
{/if}

{#if profile.canSeeNotes && member.privateNote}
	<Section title={m.form_private_note()}>
		<Alert.Root>
			<ShieldAlert aria-hidden="true" />
			<Alert.Description class="text-base whitespace-pre-line">
				{member.privateNote}
			</Alert.Description>
		</Alert.Root>
	</Section>
{/if}

{#if profile.canEdit}
	<Button
		variant="outline"
		size="xl"
		class="mt-4 w-full"
		disabled={statusPending}
		onclick={toggleStatus}
	>
		{member.status === 'active' ? m.member_make_inactive() : m.member_make_active()}
	</Button>
{/if}
