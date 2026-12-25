<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Moves between April–March years; never past the current one. */
	let { fy, current, href }: { fy: string; current: string; href: (fy: string) => string } =
		$props();

	const shift = (by: number) => {
		const start = Number(fy.slice(0, 4)) + by;
		return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
	};
</script>

<div class="flex items-center justify-between gap-2 rounded-xl border bg-card p-1">
	<Button
		variant="ghost"
		size="icon-lg"
		class="size-11"
		href={href(shift(-1))}
		aria-label={m.report_prev_year()}
	>
		<ChevronLeft aria-hidden="true" class="size-6" />
	</Button>
	<span class="text-lg font-semibold">{m.report_year({ fy })}</span>
	{#if fy < current}
		<Button
			variant="ghost"
			size="icon-lg"
			class="size-11"
			href={href(shift(1))}
			aria-label={m.report_next_year()}
		>
			<ChevronRight aria-hidden="true" class="size-6" />
		</Button>
	{:else}
		<span class="size-11"></span>
	{/if}
</div>
