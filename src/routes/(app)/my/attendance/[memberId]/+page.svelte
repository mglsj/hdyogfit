<script lang="ts">
	import MyAttendanceDetail from './MyAttendanceDetail.svelte';

	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

<MyAttendanceDetail {params} />
