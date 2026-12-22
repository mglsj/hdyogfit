<script lang="ts">
	import MembersAttendanceContent from './MembersAttendanceContent.svelte';

	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<MembersAttendanceContent {params} />
