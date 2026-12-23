<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreKeysNewContent from './MoreKeysNewContent.svelte';
</script>

<PageHeader title={m.keys_add()} back="/more/keys" />
<MoreKeysNewContent />
