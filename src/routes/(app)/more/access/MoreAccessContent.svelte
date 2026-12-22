<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { page } from '$app/state';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import Section from '#lib/components/app/Section.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { cancelInvite, getAccess } from './access.remote';
	import { personRole, roleShortLabel } from '#lib/components/app/labels.ts';

	let cancelling = $state<string | null>(null);

	async function cancel(id: string) {
		cancelling = id;
		try {
			await cancelInvite(id);
		} finally {
			cancelling = null;
		}
	}
</script>

{#if page.url.searchParams.has('invited')}
	<Alert.Root class="mb-4">
		<Alert.Description>{m.access_invite_saved()}</Alert.Description>
	</Alert.Root>
{/if}

<Button href="/more/access/invite" size="xl" class="mb-6 w-full">
	<UserPlus aria-hidden="true" data-icon="inline-start" />
	{m.access_invite()}
</Button>

<PageBoundary>
	{#snippet skeleton()}
		<Section title={m.access_people()}><RowSkeleton count={5} amount /></Section>
	{/snippet}
	{@const access = await getAccess()}

	{#if access.pending.length}
		<Section title={m.access_waiting()}>
			{#each access.pending as pending (pending.id)}
				<Item.Root variant="outline" class="bg-card">
					<Item.Content class="min-w-0">
						<Item.Title class="text-base">{pending.displayName}</Item.Title>
						<Item.Description class="wrap-anywhere">
							{pending.email} · {roleShortLabel[pending.role]()}
						</Item.Description>
					</Item.Content>
					{#if pending.role !== 'owner' || page.data.superadmin}
						<Item.Actions>
							<Button
								variant="destructive"
								disabled={cancelling === pending.id}
								onclick={() => cancel(pending.id)}
							>
								{m.access_cancel_invite()}
							</Button>
						</Item.Actions>
					{/if}
				</Item.Root>
			{/each}
		</Section>
	{/if}

	<Section title={m.access_people()}>
		{#each access.people as person (person.userId)}
			<Item.Root variant="outline" class={['flex-nowrap bg-card', !person.active && 'opacity-60']}>
				{#snippet child({ props })}
					<a href="/more/access/{person.userId}" {...props}>
						<Item.Content class="min-w-0">
							<Item.Title class="text-base">{person.displayName}</Item.Title>
							<Item.Description class="wrap-anywhere">
								{person.role === 'client' && person.members.length
									? person.members.map((g) => g.fullName).join(', ')
									: person.email}
							</Item.Description>
						</Item.Content>
						<Badge variant={person.active ? 'secondary' : 'outline'}>
							{person.active ? personRole(person) : m.access_off()}
						</Badge>
						<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
					</a>
				{/snippet}
			</Item.Root>
		{/each}
	</Section>
</PageBoundary>
