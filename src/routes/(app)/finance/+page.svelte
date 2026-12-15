<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getPackages } from './finance.remote';

	const data = $derived(await getPackages());
</script>

<PageHeader title={m.finance_title()} />

<Alert.Root class="mb-6">
	<Alert.Description>{m.finance_coming()}</Alert.Description>
</Alert.Root>

<Section title={m.packages_title()}>
	{#each data.packages as pkg (pkg.id)}
		<Item.Root variant="outline" class="flex-nowrap bg-card">
			{#snippet child({ props })}
				<a href="/finance/packages/{pkg.id}" {...props}>
					<Item.Content>
						<Item.Title class="text-lg">
							{getLocale() === 'hi' ? pkg.nameHi : pkg.nameEn}
						</Item.Title>
						{#if pkg.current}
							<Item.Description class="text-base text-foreground">
								{formatRupees(pkg.current.perClassPaise)}
								<span class="text-muted-foreground">{m.per_class()}</span>
								· {formatRupees(pkg.current.monthlyPaise)}
								<span class="text-muted-foreground">{m.per_month()}</span>
							</Item.Description>
						{/if}
						{#if pkg.upcoming}
							<Item.Description>
								{m.price_upcoming({
									date: formatDate(pkg.upcoming.effectiveFrom),
									perClass: formatRupees(pkg.upcoming.perClassPaise),
									monthly: formatRupees(pkg.upcoming.monthlyPaise)
								})}
							</Item.Description>
						{/if}
					</Item.Content>
					<ChevronRight class="size-5 shrink-0 text-muted-foreground" />
				</a>
			{/snippet}
		</Item.Root>
	{/each}
</Section>
