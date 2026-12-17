<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHeader title={m.more_backup()} back="/more" />
<div class="flex flex-col gap-5">
	<p>{m.backup_info()}</p>
	{#if data.last}<p class="text-muted-foreground">
			{m.backup_last({ date: formatDate(data.last) })}
		</p>{/if}
	{#if data.configured}
		<Button href="/more/backup/download" download size="xl" class="w-full">
			<Download aria-hidden="true" data-icon="inline-start" />{m.backup_download()}
		</Button>
	{:else}
		<Alert.Root><Alert.Description>{m.backup_missing()}</Alert.Description></Alert.Root>
	{/if}
</div>
