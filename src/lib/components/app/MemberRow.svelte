<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { initials } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { avatarTone, categoryLabel, genderLabel } from '#lib/components/app/labels.ts';

	let {
		member,
		detail,
		trailing,
		link = true
	}: {
		member: {
			id: string;
			fullName: string;
			category: 'junior' | 'senior';
			gender?: keyof typeof genderLabel | null;
			status?: string;
		};
		detail?: string | null;
		trailing?: Snippet;
		/** Off for people who can't open the member's page. */
		link?: boolean;
	} = $props();

	const category = $derived(categoryLabel[member.category]());
	const gender = $derived(member.gender ? genderLabel[member.gender]() : null);
	const inactive = $derived(member.status === 'inactive');
</script>

<Item.Root variant="outline" class={['flex-nowrap bg-card', inactive && 'opacity-60']}>
	{#snippet child({ props })}
		<svelte:element
			this={link ? 'a' : 'div'}
			href={link ? `/members/${member.id}` : undefined}
			{...props}
		>
			<Item.Media>
				<Avatar.Root aria-hidden="true" class="size-12 @max-xs:size-9">
					<Avatar.Fallback
						class="{avatarTone(member.category, member.gender)} text-base font-semibold"
					>
						{initials(member.fullName)}
					</Avatar.Fallback>
				</Avatar.Root>
			</Item.Media>
			<!-- On a phone the badge goes under the text; the arrow always stays at the end. -->
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5">
				<Item.Content class="min-w-0 basis-40">
					<Item.Title class="text-base">{member.fullName}</Item.Title>
					<Item.Description class="wrap-anywhere">
						{[category, gender, inactive ? m.status_inactive() : null, detail]
							.filter(Boolean)
							.join(' · ')}
					</Item.Description>
				</Item.Content>
				{@render trailing?.()}
			</div>
			{#if link}
				<ChevronRight aria-hidden="true" class="size-5 shrink-0 text-muted-foreground" />
			{/if}
		</svelte:element>
	{/snippet}
</Item.Root>
