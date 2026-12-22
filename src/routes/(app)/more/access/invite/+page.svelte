<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreAccessInviteContent from './MoreAccessInviteContent.svelte';
</script>

<PageHeader title={m.access_invite_title()} back="/more/access" />
<MoreAccessInviteContent />
