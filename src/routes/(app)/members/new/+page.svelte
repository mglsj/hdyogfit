<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MembersNewContent from './MembersNewContent.svelte';
</script>

<PageHeader title={m.member_new_title()} back="/members" />
<PageBoundary shape="form">
	<MembersNewContent />
</PageBoundary>
