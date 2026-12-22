<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { studioToday } from '#lib/domain/calendar.ts';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { deleteNotice, getNotices } from './notices.remote';

	type Notice = { startsOn: string; endsOn: string | null };

	let removing = $state<string | null>(null);
	let busy = $state(false);

	const plain = (date: string) => formatDate(date, { weekday: undefined });

	const today = studioToday();
	function when(n: Notice) {
		if (n.startsOn > today) return m.notices_starts({ date: plain(n.startsOn) });
		if (n.endsOn && n.endsOn < today) return m.notices_ended();
		return m.notices_showing();
	}

	async function remove() {
		if (!removing) return;
		busy = true;
		try {
			await deleteNotice(removing);
			removing = null;
		} finally {
			busy = false;
		}
	}
</script>

<p class="-mt-3 mb-4 text-muted-foreground">{m.notices_hint()}</p>

<Button href="/more/notices/new" size="xl" class="mb-6 w-full">
	<Plus aria-hidden="true" data-icon="inline-start" />
	{m.notices_add()}
</Button>

<PageBoundary>
	{#snippet skeleton()}
		<div class="flex flex-col gap-2"><RowSkeleton count={2} action /></div>
	{/snippet}
	{@const data = await getNotices()}

	<div class="flex flex-col gap-2">
		{#each data.notices as notice (notice.id)}
			<Item.Root variant="outline" class="bg-card">
				<Item.Content class="min-w-0">
					<Item.Title class="text-base">{notice.title}</Item.Title>
					{#if notice.body}
						<Item.Description class="text-foreground">{notice.body}</Item.Description>
					{/if}
					<Item.Description class="flex flex-wrap items-center gap-2">
						<Badge variant={when(notice) === m.notices_showing() ? 'default' : 'secondary'}>
							{when(notice)}
						</Badge>
						{plain(notice.startsOn)}
						{#if notice.endsOn}– {plain(notice.endsOn)}{/if}
					</Item.Description>
				</Item.Content>
				<Item.Actions>
					<Button
						variant="destructive"
						size="icon-lg"
						aria-label={m.notices_remove()}
						onclick={() => (removing = notice.id)}
					>
						<Trash aria-hidden="true" />
					</Button>
				</Item.Actions>
			</Item.Root>
		{:else}
			<Empty.Root class="border p-4">
				<Empty.Header>
					<Empty.Description class="text-base">{m.notices_empty()}</Empty.Description>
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
			<AlertDialog.Title>{m.notices_remove_title()}</AlertDialog.Title>
			<AlertDialog.Description class="text-base">{m.notices_remove_text()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class="min-h-12 bg-destructive text-white hover:bg-destructive/90"
				disabled={busy}
				onclick={remove}
			>
				{m.notices_remove()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
