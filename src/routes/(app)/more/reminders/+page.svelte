<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreRemindersContent from './MoreRemindersContent.svelte';
</script>

<PageHeader title={m.reminders_title()} back="/more" />
<PageBoundary shape="form">
	<MoreRemindersContent />
</PageBoundary>
