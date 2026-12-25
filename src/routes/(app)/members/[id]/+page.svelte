<script lang="ts">
	import Section from '#lib/components/app/Section.svelte';
	import IndianRupee from '@lucide/svelte/icons/indian-rupee';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MembersDetail from './MembersDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { data, params }: PageProps = $props();
</script>

<PageBoundary title={m.role_client_short()} back="/members" key={page.url.pathname}>
	{#snippet skeleton()}
		<div class="-mt-2 mb-4 flex items-center gap-3" aria-hidden="true">
			<Skeleton class="size-12 rounded-full" />
			<div class="flex flex-1 gap-1.5">
				<Skeleton class="h-6 w-16 rounded-full" />
				<Skeleton class="h-6 w-16 rounded-full" />
			</div>
			<Skeleton class="size-11" />
			<Skeleton class="size-11" />
		</div>
		<div class="mb-6 flex flex-col gap-2">
			{#if data.role === 'owner'}
				<Item.Root variant="outline" class="bg-card">
					<Item.Media variant="icon"><IndianRupee aria-hidden="true" /></Item.Media>
					<Item.Content>
						<Item.Title class="text-base">{m.member_fees()}</Item.Title>
					</Item.Content>
					<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
				</Item.Root>
			{/if}
			<Item.Root variant="outline" class="bg-card">
				{#snippet child({ props })}
					<a href="/members/{params.id}/attendance" {...props}>
						<Item.Media variant="icon"><CalendarCheck aria-hidden="true" /></Item.Media>
						<Item.Content>
							<Item.Title class="text-base">{m.nav_attendance()}</Item.Title>
						</Item.Content>
						<Item.Actions><ChevronRight aria-hidden="true" class="size-5" /></Item.Actions>
					</a>
				{/snippet}
			</Item.Root>
			{#if data.role === 'owner'}
				<Item.Root variant="outline" class="bg-card">
					<Item.Content>
						<Item.Title class="text-base">{m.member_coming()}</Item.Title>
						<Skeleton class="my-1 h-3 w-40" />
					</Item.Content>
					<Skeleton class="h-6 w-10 rounded-full" />
				</Item.Root>
			{/if}
		</div>
		{#if data.role === 'owner'}
			<Section title={m.plan_title()}>
				<div class="flex flex-col gap-3 rounded-xl border bg-card p-4">
					<Skeleton class="h-6 w-1/2" />
					<Skeleton class="h-5 w-1/3" />
					<Skeleton class="mt-2 h-10 w-full" />
				</div>
			</Section>
		{/if}
		<Section title={m.member_details()}>
			<dl class="grid gap-x-6 gap-y-3 rounded-xl border bg-card p-4 @md:grid-cols-2">
				{#each data.role === 'owner' ? [m.form_phone(), m.form_gender(), m.form_batch(), m.form_joining(), m.form_dob(), m.form_email(), m.form_address()] : [m.form_gender(), m.form_batch(), m.form_joining(), m.member_age_label()] as label (label)}
					<div>
						<dt class="text-sm text-muted-foreground">{label}</dt>
						<dd><Skeleton class="my-1 h-4 w-32" /></dd>
					</div>
				{/each}
			</dl>
		</Section>
	{/snippet}
	<MembersDetail {params} />
</PageBoundary>
