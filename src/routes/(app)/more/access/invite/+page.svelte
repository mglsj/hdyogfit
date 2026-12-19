<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreAccessInviteContent from './MoreAccessInviteContent.svelte';
</script>

<PageHeader title={m.access_invite_title()} back="/more/access" />
<PageBoundary shape="form">
	<MoreAccessInviteContent />
</PageBoundary>
