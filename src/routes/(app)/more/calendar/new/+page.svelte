<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreCalendarNewContent from './MoreCalendarNewContent.svelte';
</script>

<PageHeader title={m.calendar_add()} back="/more/calendar" />
<PageBoundary shape="form">
	<MoreCalendarNewContent />
</PageBoundary>
