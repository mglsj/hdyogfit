<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MembersAttendanceContent from './MembersAttendanceContent.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary
	shape="cards"
	title={m.role_client_short()}
	back="/members/{params.id}"
	key={page.url.pathname}
>
	<MembersAttendanceContent {params} />
</PageBoundary>
