<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import EditMember from './EditMember.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
</script>

<PageHeader title={m.member_edit_title()} back="/members/{params.id}" />
<PageBoundary key={params.id} shape="form">
	<EditMember id={params.id} />
</PageBoundary>
