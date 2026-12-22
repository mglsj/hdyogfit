<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import History from '@lucide/svelte/icons/history';
	import Building from '@lucide/svelte/icons/building-2';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import Languages from '@lucide/svelte/icons/languages';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import LogOut from '@lucide/svelte/icons/log-out';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Tag from '@lucide/svelte/icons/tag';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { clearUserData, loadQueue } from '#lib/attendance/queue.ts';
	import type { PageProps } from '../$types';

	let { data }: PageProps = $props();

	/** Unsent attendance would be lost: say so. Then forget this person's data on this phone. */
	function signOut(event: SubmitEvent) {
		const unsent = loadQueue(localStorage, data.userId).length;
		if (unsent && !confirm(m.attendance_signout_unsent({ count: unsent }))) {
			event.preventDefault();
			return;
		}
		clearUserData(localStorage, data.userId);
		void globalThis.caches?.delete('pages');
	}

	type Link = { href: string; label: string; icon: typeof Clock };
	type Group = { title: string; links: Link[] };

	// Most used first within each group; superadmins see everything, clients only their own settings.
	const groups = $derived<Group[]>([
		...(data.role === 'owner'
			? [
					{
						title: m.more_group_studio(),
						links: [
							{ href: '/more/batches', label: m.more_batches(), icon: Clock },
							{ href: '/more/calendar', label: m.more_calendar(), icon: CalendarDays },
							{ href: '/more/packages', label: m.money_prices(), icon: Tag },
							{ href: '/more/studio', label: m.studio_title(), icon: Building }
						]
					},
					{
						title: m.more_group_people(),
						links: [
							{ href: '/more/notices', label: m.more_notices(), icon: Megaphone },
							{ href: '/more/access', label: m.more_access(), icon: ShieldCheck }
						]
					},
					{
						title: m.more_group_money(),
						links: [{ href: '/more/reminders', label: m.reminders_title(), icon: ReceiptText }]
					}
				]
			: []),
		...(data.superadmin
			? [
					{
						title: m.more_group_records(),
						links: [
							{ href: '/more/activity', label: m.activity_title(), icon: History },
							{ href: '/more/backup', label: m.more_backup(), icon: Download }
						]
					}
				]
			: []),
		{
			title: m.more_group_you(),
			links: [{ href: '/more/settings', label: m.more_settings(), icon: Languages }]
		}
	]);
</script>

<PageHeader title={m.more_title()} />

<div class="flex flex-col gap-6">
	{#each groups as group, i (group.title)}
		<section aria-labelledby="more-group-{i}">
			<h2
				id="more-group-{i}"
				class="mb-2 px-1 text-sm font-semibold tracking-wide text-muted-foreground uppercase"
			>
				{group.title}
			</h2>
			<Item.Group class="gap-2">
				{#each group.links as link (link.href)}
					<Item.Root variant="outline" class="bg-card">
						{#snippet child({ props })}
							<a href={link.href} {...props}>
								<Item.Media variant="icon">
									<link.icon aria-hidden="true" class="size-6" />
								</Item.Media>
								<Item.Content><Item.Title class="text-base">{link.label}</Item.Title></Item.Content>
								<ChevronRight aria-hidden="true" class="size-5 text-muted-foreground" />
							</a>
						{/snippet}
					</Item.Root>
				{/each}
			</Item.Group>
		</section>
	{/each}
</div>

<form method="POST" action="/logout" class="mt-8" onsubmit={signOut}>
	<Button type="submit" variant="destructive" size="xl" class="w-full">
		<LogOut aria-hidden="true" data-icon="inline-start" />
		{m.sign_out()}
	</Button>
</form>
