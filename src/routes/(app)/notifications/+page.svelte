<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getNotifications, markSeen } from './notifications.remote';

	type Notice = NonNullable<Awaited<ReturnType<typeof getNotifications>>>['items'][number];

	const notifications = $derived(await getNotifications());
	const items = $derived(notifications?.items ?? []);

	const groups = $derived(
		[
			{
				title: m.notifications_decide(),
				items: items.filter((n) => n.kind === 'mark_review' || n.kind === 'expired_visit')
			},
			{ title: m.notifications_fees(), items: items.filter((n) => n.kind === 'due') },
			{ title: m.notifications_renewals(), items: items.filter((n) => n.kind === 'renewal') }
		].filter((g) => g.items.length)
	);

	function text(n: Notice) {
		switch (n.kind) {
			case 'mark_review':
				return m.notifications_mark_review({ name: n.name, date: formatDate(n.date) });
			case 'expired_visit':
				return m.notifications_expired_visit({ name: n.name, date: formatDate(n.date) });
			case 'due':
				return m.notifications_due({ name: n.name, amount: formatRupees(n.duePaise) });
			case 'renewal':
				return m.notifications_renewal({ name: n.name, date: formatDate(n.renewsOn) });
		}
	}

	function detail(n: Notice) {
		return n.kind === 'due' ? m.notifications_due_since({ date: formatDate(n.since) }) : undefined;
	}

	// Opening the page counts as seeing everything on it: the bell's count clears, while
	// what was new stays marked "New" until the next visit.
	// Not reactive on purpose: it only remembers keys already sent, nothing renders from it.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const fresh = new Set<string>();
	$effect(() => {
		const unseen = items.filter((n) => !n.seen && !fresh.has(n.key)).map((n) => n.key);
		if (!unseen.length) return;
		for (const key of unseen) fresh.add(key);
		void markSeen(unseen).catch(() => {});
	});
</script>

<PageHeader title={m.notifications_title()} back="/" />

{#if groups.length}
	{#each groups as group (group.title)}
		<Section title={group.title}>
			<Item.Group class="gap-2">
				{#each group.items as n (n.key)}
					<Item.Root variant="outline" class="bg-card">
						{#snippet child({ props })}
							<a href={n.href} {...props}>
								<Item.Content class="min-w-0">
									<Item.Title class="text-base wrap-anywhere whitespace-normal">
										{text(n)}
									</Item.Title>
									{#if detail(n)}
										<Item.Description>{detail(n)}</Item.Description>
									{/if}
								</Item.Content>
								{#if !n.seen || fresh.has(n.key)}<Badge>{m.notifications_new()}</Badge>{/if}
								<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
							</a>
						{/snippet}
					</Item.Root>
				{/each}
			</Item.Group>
		</Section>
	{/each}
{:else}
	<Empty.Root class="border">
		<Empty.Header>
			<Empty.Title>{m.notifications_none()}</Empty.Title>
		</Empty.Header>
	</Empty.Root>
{/if}
