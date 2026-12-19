<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import NotificationsContent from './NotificationsContent.svelte';
</script>

<PageHeader title={m.notifications_title()} back="/" />
<PageBoundary shape="list">
	<NotificationsContent />
</PageBoundary>
