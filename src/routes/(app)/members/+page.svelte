<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MembersContent from './MembersContent.svelte';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import { Button } from '#lib/components/ui/button/index.js';

	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHeader title={m.members_title()}>
	{#snippet actions()}
		{#if data.role === 'owner'}
			<Button href="/members/new" class="hidden md:inline-flex" size="lg">
				<UserPlus aria-hidden="true" data-icon="inline-start" />
				{m.member_add()}
			</Button>
		{/if}
	{/snippet}
</PageHeader>
<PageBoundary shape="members">
	<MembersContent {data} />
</PageBoundary>
