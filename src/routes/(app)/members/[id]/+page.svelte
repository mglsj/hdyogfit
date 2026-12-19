<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MembersDetail from './MembersDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="profile" title={m.role_client_short()} back="/members" key={page.url.pathname}>
	<MembersDetail {params} />
</PageBoundary>
