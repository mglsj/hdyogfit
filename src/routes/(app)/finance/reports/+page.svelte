<script lang="ts">
	import BookOpen from '@lucide/svelte/icons/book-open';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import HandCoins from '@lucide/svelte/icons/hand-coins';
	import Landmark from '@lucide/svelte/icons/landmark';
	import NotebookTabs from '@lucide/svelte/icons/notebook-tabs';
	import Receipt from '@lucide/svelte/icons/receipt';
	import Sheet from '@lucide/svelte/icons/sheet';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import * as Item from '#lib/components/ui/item/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { reportHint, reportTitle } from './tables';

	const reports = [
		{ href: '/finance/reports/fees', key: 'fees', icon: Sheet },
		{ href: '/finance/reports/dues', key: 'dues', icon: TriangleAlert },
		{ href: '/finance/reports/payments', key: 'payments', icon: HandCoins },
		{ href: '/finance/reports/expenses', key: 'expenses', icon: Receipt },
		{ href: '/finance/reports/daybook', key: 'daybook', icon: BookOpen },
		{ href: '/finance/reports/ledger', key: 'ledger', icon: NotebookTabs },
		{ href: '/finance/reports/capital', key: 'capital', icon: Landmark },
		{ href: '/finance/reports/attendance', key: 'attendance', icon: CalendarCheck },
		{ href: '/finance/reports/plans', key: 'plans', icon: ClipboardList }
	] as const;
</script>

<PageHeader title={m.reports_title()} back="/finance" />
<p class="mb-4 text-muted-foreground">{m.reports_hint()}</p>

<div class="flex flex-col gap-2">
	{#each reports as r (r.key)}
		<Item.Root variant="outline" class="min-h-16">
			{#snippet child({ props })}
				<a href={r.href} {...props}>
					<Item.Media variant="icon"><r.icon aria-hidden="true" /></Item.Media>
					<Item.Content>
						<Item.Title class="text-base">{reportTitle[r.key]()}</Item.Title>
						<Item.Description>{reportHint[r.key]()}</Item.Description>
					</Item.Content>
					<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
				</a>
			{/snippet}
		</Item.Root>
	{/each}
</div>
