<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** For choices that fill in after the page is drawn: says so if they never arrived. */
	let { of }: { of: { error: unknown; loading: boolean; refresh: () => Promise<void> } } = $props();
</script>

{#if of.error}
	<Alert.Root variant="destructive">
		<Alert.Description class="flex flex-col items-start gap-2 text-base">
			{m.something_wrong()}
			<Button
				type="button"
				variant="outline"
				size="lg"
				disabled={of.loading}
				onclick={() => void of.refresh().catch(() => {})}
			>
				{m.retry()}
			</Button>
		</Alert.Description>
	</Alert.Root>
{/if}
