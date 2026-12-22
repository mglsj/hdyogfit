<script lang="ts">
	import FormSkeleton from '#lib/components/app/skeletons/FormSkeleton.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import EditMember from './EditMember.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
</script>

<PageHeader title={m.member_edit_title()} back="/members/{params.id}" />
<PageBoundary key={params.id}>
	{#snippet skeleton()}
		<FormSkeleton
			fields={[
				m.form_category(),
				m.form_name(),
				m.form_gender(),
				m.form_phone(),
				m.form_batch(),
				m.form_joining()
			]}
		/>
	{/snippet}
	<EditMember id={params.id} />
</PageBoundary>
