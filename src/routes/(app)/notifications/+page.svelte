<script lang="ts">
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import NotificationsContent from './NotificationsContent.svelte';
</script>

<PageHeader title={m.notifications_title()} back="/" />
<PageBoundary>
	{#snippet skeleton()}
		<div class="flex flex-col gap-2"><RowSkeleton count={5} detail={false} /></div>
	{/snippet}
	<NotificationsContent />
</PageBoundary>
