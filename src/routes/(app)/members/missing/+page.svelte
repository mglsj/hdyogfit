<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MembersMissingContent from './MembersMissingContent.svelte';
</script>

<PageHeader title={m.missing_title()} back="/members" />
<MembersMissingContent />
