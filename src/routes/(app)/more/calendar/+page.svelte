<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreCalendarContent from './MoreCalendarContent.svelte';
</script>

<PageHeader title={m.calendar_title()} back="/more" />
<MoreCalendarContent />
