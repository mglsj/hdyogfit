<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreSettingsContent from './MoreSettingsContent.svelte';
</script>

<PageHeader title={m.settings_title()} back="/more" />
<PageBoundary shape="form">
	<MoreSettingsContent />
</PageBoundary>
