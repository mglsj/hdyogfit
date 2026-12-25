<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import X from '@lucide/svelte/icons/x';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import SelectMenu from '#lib/components/app/SelectMenu.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import {
		getPerson,
		giveMemberAccess,
		removeMemberAccess,
		setAccessOn,
		takeOwnerRole
	} from '../access.remote';
	import { personRole } from '#lib/components/app/labels.ts';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const data = $derived(await getPerson(params.userId));
	const person = $derived(data.person);
	const give = $derived(giveMemberAccess.for(params.userId));
	let busy = $state(false);
	let removing = $state(false);

	async function run(action: () => Promise<unknown>) {
		busy = true;
		try {
			await action();
		} finally {
			busy = false;
		}
	}
</script>

<PageHeader title={person.displayName} back="/more/access" />

<div class="mb-6 flex flex-wrap items-center gap-2">
	<Badge variant="secondary" class="text-sm">{personRole(person)}</Badge>
	{#if !person.active}<Badge variant="outline" class="text-sm">{m.access_off()}</Badge>{/if}
	<span class="text-muted-foreground">{person.email}</span>
</div>

{#if person.role === 'client'}
	<Section title={m.access_can_see()}>
		{#each person.members as grant (grant.memberId)}
			<Item.Root variant="outline" class="bg-card">
				<Item.Content>
					<Item.Title class="text-base">{grant.fullName}</Item.Title>
					{#if grant.byEmail}<Item.Description>{m.access_by_email()}</Item.Description>{/if}
				</Item.Content>
				{#if grant.given}<Item.Actions>
						<Button
							variant="destructive"
							size="icon-lg"
							class="size-11"
							aria-label={m.remove()}
							disabled={busy}
							onclick={() =>
								run(() => removeMemberAccess({ userId: person.userId, memberId: grant.memberId }))}
						>
							<X aria-hidden="true" />
						</Button>
					</Item.Actions>{/if}
			</Item.Root>
		{:else}
			<p class="rounded-xl border p-4 text-muted-foreground">{m.access_sees_nobody()}</p>
		{/each}

		{#if data.otherMembers.length}
			<form {...give} class="flex flex-col gap-2 sm:flex-row">
				<input {...give.fields.userId.as('hidden', person.userId)} />
				<SelectMenu
					aria-label={m.access_give()}
					aria-describedby={give.fields.memberId.issues() ? 'member-error' : undefined}
					{...give.fields.memberId.as('select')}
					empty={m.choose()}
					options={data.otherMembers.map((o) => ({ value: o.id, label: o.fullName }))}
				/>
				<Button type="submit" size="lg" class="min-h-11" disabled={give.pending > 0}>
					{m.access_give()}
				</Button>
			</form>
			<Field.Error id="member-error" errors={give.fields.memberId.issues()} />
		{/if}
	</Section>
{/if}

{#if person.role === 'instructor'}
	<Item.Root variant="outline" class="bg-card">
		{#snippet child({ props })}
			<a href="/work/{person.userId}" {...props}>
				<Item.Media variant="icon"><CalendarDays aria-hidden="true" /></Item.Media>
				<Item.Content>
					<Item.Title class="text-base">{m.teacher_record()}</Item.Title>
				</Item.Content>
				<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
			</a>
		{/snippet}
	</Item.Root>
{/if}

{#if data.canChange}
	<Button
		variant={person.active ? 'destructive' : 'default'}
		size="xl"
		class="mt-6 w-full"
		disabled={busy}
		onclick={() => run(() => setAccessOn({ userId: person.userId, active: !person.active }))}
	>
		{person.active ? m.access_turn_off() : m.access_turn_on()}
	</Button>
	{#if person.role === 'owner'}
		<Button
			variant="destructive"
			size="xl"
			class="mt-3 w-full"
			disabled={busy}
			onclick={() => (removing = true)}
		>
			{m.access_remove_owner()}
		</Button>
	{/if}
{:else if person.role === 'owner'}
	<p class="mt-6 text-muted-foreground">
		{person.superadmin ? m.access_superadmin_hint() : m.access_owner_hint()}
	</p>
{/if}

<AlertDialog.Root bind:open={removing}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{m.access_remove_owner_title({ name: person.displayName })}
			</AlertDialog.Title>
			<AlertDialog.Description class="text-base">
				{m.access_remove_owner_text()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				class="min-h-12"
				disabled={busy}
				onclick={() =>
					run(async () => {
						await takeOwnerRole(person.userId);
						removing = false;
					})}
			>
				{m.access_remove_owner()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
