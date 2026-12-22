<script lang="ts">
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreSettingsContent from './MoreSettingsContent.svelte';
</script>

<PageHeader title={m.settings_title()} back="/more" />
<PageBoundary>
	{#snippet skeleton()}
		<FormSkeleton fields={[m.settings_language()]} />
	{/snippet}
	<MoreSettingsContent />
</PageBoundary>
