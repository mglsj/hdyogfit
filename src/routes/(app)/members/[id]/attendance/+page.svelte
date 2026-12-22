<script lang="ts">
	import MembersAttendanceContent from './MembersAttendanceContent.svelte';

	import type { PageProps } from './$types';
	let { data, params }: PageProps = $props();
</script>

<MembersAttendanceContent {data} {params} />
