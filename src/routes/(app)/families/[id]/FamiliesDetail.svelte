<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import MemberRow from '#lib/components/app/MemberRow.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getFamilyProfile } from '../../members/members.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const family = $derived(await getFamilyProfile(params.id));
</script>

<PageHeader title={m.family_title({ name: family.name })} back="/members" />
<Section title={m.family_members()}>
	{#each family.members as member (member.id)}
		<MemberRow {member} detail={member.batchName} />
	{/each}
</Section>
