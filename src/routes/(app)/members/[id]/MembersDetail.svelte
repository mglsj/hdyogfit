<script lang="ts">
	import Phone from '@lucide/svelte/icons/phone';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Pencil from '@lucide/svelte/icons/pencil';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import IndianRupee from '@lucide/svelte/icons/indian-rupee';
	import User from '@lucide/svelte/icons/user';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import WhatsAppShare from '#lib/components/app/WhatsAppShare.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { categoryReviewDue } from '#lib/domain/members.ts';
	import { formatDate, formatPhone, initials, telLink, whatsappLink } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { avatarTone, categoryLabel, genderLabel } from '#lib/components/app/labels.ts';
	import { changeMemberStatus, getMemberProfile } from '../members.remote';
	import { getMemberPlans } from '../../billing.remote';
	import PlanSection from './PlanSection.svelte';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const [profile, plans] = $derived(
		await Promise.all([getMemberProfile(params.id), getMemberPlans(params.id)])
	);
	const member = $derived(profile.member);
	const reviewDue = $derived(categoryReviewDue(member, profile.today));
	const coming = $derived(member.status === 'active');

	let statusPending = $state(false);
	let confirmNotComing = $state(false);
	let welcomeOpen = $state(false);
	let birthdayOpen = $state(false);

	async function setComing(value: boolean) {
		statusPending = true;
		try {
			await changeMemberStatus({ id: member.id, status: value ? 'active' : 'inactive' });
		} finally {
			statusPending = false;
		}
	}

	// Turning it off is easy to do by mistake, so it asks first; turning it back on doesn't.
	function onComingChange(value: boolean) {
		if (value) void setComing(true);
		else confirmNotComing = true;
	}

	const kid = $derived(member.category === 'junior');
	/** Calls and messages about a kid go to the first guardian with a number. */
	const contactNumber = $derived(
		kid
			? member.guardians.map((g) => g.guardianMember?.phone ?? g.phone).find(Boolean)
			: member.phone
	);

	const age = $derived(member.age === null ? null : m.member_age({ age: member.age }));
	const details = $derived([
		...(kid || profile.partial
			? []
			: [{ label: m.form_phone(), value: member.phone ? formatPhone(member.phone) : null }]),
		{ label: m.form_gender(), value: member.gender ? genderLabel[member.gender]() : null },
		{ label: m.form_batch(), value: member.defaultBatch?.name },
		{ label: m.form_joining(), value: formatDate(member.joiningDate) },
		...(profile.partial
			? [{ label: m.member_age_label(), value: age }]
			: [
					{
						label: m.form_dob(),
						value: member.dateOfBirth ? `${formatDate(member.dateOfBirth)} · ${age}` : null
					},
					...(kid ? [] : [{ label: m.form_email(), value: member.email }]),
					{ label: m.form_address(), value: member.address, wide: true }
				])
	]);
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

<!-- Who they are at a glance, with the two ways to reach them. -->
<div class="-mt-2 mb-4 flex items-center gap-3">
	<Avatar.Root aria-hidden="true" class="size-12">
		<Avatar.Fallback class="{avatarTone(member.category, member.gender)} text-lg font-semibold">
			{initials(member.fullName)}
		</Avatar.Fallback>
	</Avatar.Root>
	<div class="flex min-w-0 flex-1 flex-wrap gap-1.5">
		<Badge variant="secondary" class="text-sm">{categoryLabel[member.category]()}</Badge>
		{#if member.gender}
			<Badge variant="secondary" class="text-sm">{genderLabel[member.gender]()}</Badge>
		{/if}
		{#if member.defaultBatch}
			<Badge variant="secondary" class="text-sm">{member.defaultBatch.name}</Badge>
		{/if}
		{#if !coming}
			<Badge variant="destructive" class="text-sm">{m.member_not_coming()}</Badge>
		{/if}
	</div>
	{#if contactNumber}
		<Button
			href={telLink(contactNumber)}
			variant="outline"
			size="icon-lg"
			class="size-11"
			aria-label={m.member_call()}
		>
			<Phone aria-hidden="true" />
		</Button>
	{/if}
	{#if profile.studioName}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="outline"
						size="icon-lg"
						class="size-11"
						aria-label={m.member_whatsapp_menu()}
					>
						<MessageCircle aria-hidden="true" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="min-w-56">
				{#if contactNumber}
					<DropdownMenu.Item class="min-h-12 text-base">
						{#snippet child({ props })}
							<a {...props} href={whatsappLink(contactNumber!)} target="_blank" rel="noopener">
								{m.member_open_chat()}
							</a>
						{/snippet}
					</DropdownMenu.Item>
					<DropdownMenu.Separator />
				{/if}
				<DropdownMenu.Item class="min-h-12 text-base" onSelect={() => (welcomeOpen = true)}>
					{m.wa_welcome_label()}
				</DropdownMenu.Item>
				{#if member.dateOfBirth}
					<DropdownMenu.Item class="min-h-12 text-base" onSelect={() => (birthdayOpen = true)}>
						{m.wa_birthday_label()}
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{:else if contactNumber}
		<Button
			href={whatsappLink(contactNumber)}
			target="_blank"
			rel="noopener"
			variant="outline"
			size="icon-lg"
			class="size-11"
			aria-label={m.member_whatsapp()}
		>
			<MessageCircle aria-hidden="true" />
		</Button>
	{/if}
</div>

{#if profile.studioName}
	{@const studio = profile.studioName}
	<WhatsAppShare
		trigger={false}
		bind:open={welcomeOpen}
		phone={contactNumber}
		label={m.wa_welcome_label()}
		build={(locale: 'en' | 'hi') => m.wa_welcome({ name: member.fullName, studio }, { locale })}
	/>
	<WhatsAppShare
		trigger={false}
		bind:open={birthdayOpen}
		phone={contactNumber}
		label={m.wa_birthday_label()}
		build={(locale: 'en' | 'hi') => m.wa_birthday({ name: member.fullName, studio }, { locale })}
	/>
{/if}

{#if reviewDue && profile.canEdit}
	<Alert.Root class="mb-4">
		<Alert.Description>{m.member_review_due()}</Alert.Description>
	</Alert.Root>
{/if}

<!-- The places people go most from here, plus whether they still come. -->
<Item.Group class="mb-6 gap-2">
	{#if plans}
		<Item.Root variant="outline" class="bg-card">
			{#snippet child({ props })}
				<a href="/finance/payer/{encodeURIComponent(plans.party)}" {...props}>
					<Item.Media variant="icon"><IndianRupee aria-hidden="true" /></Item.Media>
					<Item.Content>
						<Item.Title class="text-base">{m.member_fees()}</Item.Title>
					</Item.Content>
					<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
				</a>
			{/snippet}
		</Item.Root>
	{/if}
	<Item.Root variant="outline" class="bg-card">
		{#snippet child({ props })}
			<a href="/members/{member.id}/attendance" {...props}>
				<Item.Media variant="icon"><CalendarCheck aria-hidden="true" /></Item.Media>
				<Item.Content>
					<Item.Title class="text-base">{m.nav_attendance()}</Item.Title>
				</Item.Content>
				<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
			</a>
		{/snippet}
	</Item.Root>
	{#if profile.canEdit}
		<Item.Root
			variant="outline"
			class={coming ? 'bg-card' : 'border-destructive/40 bg-destructive/5'}
		>
			{#snippet child({ props })}
				<label {...props}>
					<Item.Content>
						<Item.Title class="text-base">{m.member_coming()}</Item.Title>
						<Item.Description>
							{coming ? m.member_coming_hint() : m.member_not_coming()}
						</Item.Description>
					</Item.Content>
					<Item.Actions>
						<Switch
							bind:checked={() => coming, onComingChange}
							disabled={statusPending}
							class="scale-125"
						/>
					</Item.Actions>
				</label>
			{/snippet}
		</Item.Root>
	{/if}
</Item.Group>

<PlanSection memberId={member.id} {plans} />

<Section title={m.member_details()}>
	<dl class="grid gap-x-6 gap-y-3 rounded-xl border bg-card p-4 text-base @md:grid-cols-2">
		{#each details as row (row.label)}
			<div class={row.wide ? '@md:col-span-2' : ''}>
				<dt class="text-sm text-muted-foreground">{row.label}</dt>
				<dd class="whitespace-pre-line">{row.value || '—'}</dd>
			</div>
		{/each}
	</dl>
</Section>

{#if member.guardians.length || !kid}
	<Section title={kid ? m.member_guardians() : m.member_emergency()}>
		{#each member.guardians as contact (contact.id)}
			{@const person = contact.guardianMember}
			{@const name = person?.fullName ?? contact.name}
			{@const phone = person ? person.phone : contact.phone}
			{@const email = person ? person.email : contact.email}
			<!-- The whole card opens their page; the call button sits above that link. -->
			<Item.Root
				variant="outline"
				class={['relative flex-nowrap bg-card', contact.canOpen && 'hover:bg-muted']}
			>
				<Item.Media>
					<!-- Initials for a member, like in the members list; a plain figure for anyone else. -->
					<Avatar.Root aria-hidden="true" class="size-12 @max-xs:size-9">
						<Avatar.Fallback
							class={person
								? `${avatarTone('senior', person.gender)} text-base font-semibold`
								: 'text-muted-foreground'}
						>
							{#if person}{initials(person.fullName)}{:else}<User class="size-5" />{/if}
						</Avatar.Fallback>
					</Avatar.Root>
				</Item.Media>
				<Item.Content class="min-w-0">
					<Item.Title class="line-clamp-none flex-wrap gap-y-0.5 text-base">
						{#if person && contact.canOpen}
							<a
								href="/members/{person.id}"
								class="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
							>
								{name}
							</a>
						{:else}{name ?? m.contact_unnamed()}{/if}
						{#if person}<Badge variant="secondary">{m.contact_is_member()}</Badge>{/if}
					</Item.Title>
					<Item.Description class="wrap-anywhere">
						{[contact.relation, phone ? formatPhone(phone) : null, email]
							.filter(Boolean)
							.join(' · ')}
					</Item.Description>
				</Item.Content>
				<Item.Actions>
					{#if phone}
						<Button
							href={telLink(phone)}
							variant="outline"
							size="icon-lg"
							class="relative z-10 size-11"
							aria-label={m.contact_call({ name: name ?? formatPhone(phone) })}
						>
							<Phone aria-hidden="true" />
						</Button>
					{/if}
				</Item.Actions>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.contact_none()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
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
					<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
				</a>
			{/snippet}
		</Item.Root>
	</Section>
{/if}

{#if member.privateNote}
	<Section title={m.form_private_note()}>
		<Alert.Root>
			<ShieldAlert aria-hidden="true" />
			<Alert.Description class="text-base whitespace-pre-line">
				{member.privateNote}
			</Alert.Description>
		</Alert.Root>
	</Section>
{/if}

<AlertDialog.Root bind:open={confirmNotComing}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.member_inactive_confirm({ name: member.fullName })}</AlertDialog.Title>
			<AlertDialog.Description>{m.member_inactive_confirm_hint()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				class="min-h-12"
				onclick={async () => {
					confirmNotComing = false;
					await setComing(false);
				}}
			>
				{m.member_make_inactive()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
