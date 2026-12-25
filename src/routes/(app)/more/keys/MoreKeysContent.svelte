<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { deleteKey, getKeys, switchKey } from './keys.remote';

	let removing = $state<Awaited<ReturnType<typeof getKeys>>[number] | null>(null);
	let busy = $state<string | null>(null);

	/** Two keys can share a name, so each also shows how it begins and who made it. */
	const which = (key: { start: string | null; madeBy: string | null }) =>
		m.keys_which({ start: key.start ?? '', name: key.madeBy ?? '' });
	const plain = (at: Date) => formatDate(studioToday(at), { weekday: undefined });

	async function run(id: string, work: () => Promise<unknown>) {
		busy = id;
		try {
			await work();
			removing = null;
		} catch {
			toast.error(m.something_wrong());
		} finally {
			busy = null;
		}
	}
</script>

<p class="-mt-3 mb-4 text-muted-foreground">{m.keys_intro()}</p>

<Button href="/more/keys/new" size="xl" class="mb-6 w-full">
	<Plus aria-hidden="true" data-icon="inline-start" />
	{m.keys_add()}
</Button>

<PageBoundary>
	{#snippet skeleton()}
		<div class="flex flex-col gap-2"><RowSkeleton count={2} action /></div>
	{/snippet}

	<div class="flex flex-col gap-2">
		{#each await getKeys() as key (key.id)}
			<Item.Root variant="outline" class="flex-nowrap bg-card">
				<Item.Content class="min-w-0">
					<Item.Title class="text-base wrap-anywhere">{key.name}</Item.Title>
					<Item.Description class="line-clamp-none wrap-anywhere">{which(key)}</Item.Description>
					<Item.Description class="line-clamp-none">
						{key.lastUsedAt ? m.keys_used({ date: plain(key.lastUsedAt) }) : m.keys_unused()}
						{#if key.expiresAt}· {m.keys_until({ date: plain(key.expiresAt) })}{/if}
					</Item.Description>
					<div class="flex flex-wrap gap-1">
						<Badge variant="secondary">{m.keys_look()}</Badge>
						{#if key.change}<Badge variant="secondary">{m.keys_change()}</Badge>{/if}
						{#if key.database}
							<Badge variant="destructive" class="h-auto whitespace-normal">
								{m.keys_database()}
							</Badge>
						{/if}
					</div>
				</Item.Content>
				<Item.Actions class="gap-5">
					<Switch
						aria-label={m.keys_on({ name: key.name })}
						checked={key.enabled}
						disabled={busy === key.id}
						onCheckedChange={(on: boolean) => run(key.id, () => switchKey({ id: key.id, on }))}
					/>
					<Button
						variant="destructive"
						size="icon-lg"
						class="size-11"
						aria-label="{m.keys_remove()}: {key.name}"
						onclick={() => (removing = key)}
					>
						<Trash aria-hidden="true" />
					</Button>
				</Item.Actions>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.keys_empty()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{/each}
	</div>
</PageBoundary>

<AlertDialog.Root
	open={removing !== null}
	onOpenChange={(open: boolean) => {
		if (!open) removing = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.keys_remove_title({ name: removing?.name ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description class="text-base wrap-anywhere">
				{#if removing}{which(removing)}.{/if}
				{m.keys_remove_text()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				class="min-h-12"
				disabled={busy !== null}
				onclick={() => {
					const key = removing;
					if (key) void run(key.id, () => deleteKey(key.id));
				}}
			>
				{m.keys_remove()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
