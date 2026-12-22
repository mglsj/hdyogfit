<script lang="ts">
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MoreStudioContent from './MoreStudioContent.svelte';
</script>

<PageHeader title={m.studio_title()} back="/more" />
<PageBoundary>
	{#snippet skeleton()}
		<p class="mb-4 text-muted-foreground">{m.studio_hint()}</p>
		<FormSkeleton
			fields={[
				m.studio_name(),
				m.studio_address(),
				m.studio_phone(),
				m.studio_upi(),
				m.studio_upi_name()
			]}
		/>
	{/snippet}
	<MoreStudioContent />
</PageBoundary>
