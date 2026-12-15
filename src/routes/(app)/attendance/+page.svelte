<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import ClassCard from '#lib/components/app/ClassCard.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getHome } from '../home.remote';

	const home = $derived(await getHome());
</script>

<PageHeader title={m.attendance_title()} />

<Alert.Root class="mb-4">
	<Alert.Description>{m.attendance_coming()}</Alert.Description>
</Alert.Root>

{#if home.kind === 'staff'}
	<p class="mb-2 text-muted-foreground">{formatDate(home.today, { weekday: 'long' })}</p>
	<div class="flex flex-col gap-2">
		{#each home.classes as session (session.batchId)}
			<ClassCard {session} memberCount={session.memberCount} />
		{:else}
			<p class="rounded-xl border p-4 text-muted-foreground">{m.home_no_classes()}</p>
		{/each}
	</div>
{/if}
