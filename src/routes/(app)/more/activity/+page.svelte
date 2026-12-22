<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreActivityContent from './MoreActivityContent.svelte';
</script>

<PageHeader title={m.activity_title()} back="/more" />
<MoreActivityContent />
