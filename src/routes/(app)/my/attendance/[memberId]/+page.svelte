<script lang="ts">
	import PageBoundary from '#lib/components/app/PageBoundary.svelte';

	import { m } from '#lib/paraglide/messages.js';
	import MyAttendanceDetail from './MyAttendanceDetail.svelte';

	import { page } from '$app/state';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<PageBoundary shape="cards" title={m.attendance_title()} back="/" key={page.url.pathname}>
	<MyAttendanceDetail {params} />
</PageBoundary>
