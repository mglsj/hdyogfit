<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import Languages from '@lucide/svelte/icons/languages';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import LogOut from '@lucide/svelte/icons/log-out';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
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

	const links = $derived([
		...(data.role === 'owner'
			? [
					{ href: '/more/batches', label: m.more_batches(), icon: Clock },
					{ href: '/more/calendar', label: m.more_calendar(), icon: CalendarDays },
					{ href: '/more/notices', label: m.more_notices(), icon: Megaphone },
					{ href: '/more/import', label: m.more_import(), icon: FileSpreadsheet },
					{ href: '/more/backup', label: m.more_backup(), icon: Download },
					{ href: '/more/access', label: m.more_access(), icon: ShieldCheck }
				]
			: []),
		{ href: '/more/settings', label: m.more_settings(), icon: Languages }
	]);
</script>

<PageHeader title={m.more_title()} />

<div class="flex flex-col gap-2">
	{#each links as link (link.href)}
		<Item.Root variant="outline" class="flex-nowrap bg-card">
			{#snippet child({ props })}
				<a href={link.href} {...props}>
					<Item.Media variant="icon"><link.icon class="size-6" /></Item.Media>
					<Item.Content><Item.Title class="text-base">{link.label}</Item.Title></Item.Content>
					<ChevronRight class="size-5 text-muted-foreground" />
				</a>
			{/snippet}
		</Item.Root>
	{/each}
</div>

<form method="POST" action="/logout" class="mt-8" onsubmit={signOut}>
	<Button type="submit" variant="outline" size="xl" class="w-full">
		<LogOut data-icon="inline-start" />
		{m.sign_out()}
	</Button>
</form>
