<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreAccessContent from './MoreAccessContent.svelte';
</script>

<PageHeader title={m.access_title()} back="/more" />
<MoreAccessContent />
