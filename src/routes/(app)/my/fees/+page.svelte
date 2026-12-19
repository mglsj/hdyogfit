<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MyFeesContent from './MyFeesContent.svelte';
</script>

<PageHeader title={m.portal_fees_title()} back="/" />
<PageBoundary shape="cards">
	<MyFeesContent />
</PageBoundary>
