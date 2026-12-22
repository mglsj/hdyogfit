<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreNoticesContent from './MoreNoticesContent.svelte';
</script>

<PageHeader title={m.notices_title()} back="/more" />
<MoreNoticesContent />
