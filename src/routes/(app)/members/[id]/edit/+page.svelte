<script lang="ts">
	import EditMember from './EditMember.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
</script>

{#key params.id}
	<EditMember id={params.id} />
{/key}
