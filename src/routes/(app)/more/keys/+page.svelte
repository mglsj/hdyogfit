<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreKeysContent from './MoreKeysContent.svelte';
</script>

<PageHeader title={m.keys_title()} back="/more" />
<MoreKeysContent />
