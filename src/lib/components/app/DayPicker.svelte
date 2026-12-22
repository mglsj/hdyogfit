<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { goto } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { addDays } from '#lib/format.ts';
	import type { StudioDate } from '#lib/domain/calendar.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Moves a page between days with `?date=` in its address; today needs no date. */
	let {
		day,
		today,
		last = today
	}: {
		day: StudioDate;
		today: StudioDate;
		/** The latest day to offer, when that is after today. */
		last?: StudioDate;
	} = $props();

	function open(value: string) {
		if (!value || value > last) return;
		void goto(value === today ? '?' : `?date=${value}`, { replace: true, reset: false });
	}
</script>

<div class="mb-4 flex items-center gap-2">
	<Button
		variant="outline"
		class="size-12 shrink-0"
		aria-label={m.day_previous()}
		onclick={() => open(addDays(day, -1))}
	>
		<ChevronLeft aria-hidden="true" class="size-6" />
	</Button>
	<Input
		id="roster-day"
		name="roster-day"
		type="date"
		autocomplete="off"
		enterkeyhint="done"
		aria-label={m.day_label()}
		class="min-h-12 flex-1 text-base sm:max-w-56"
		max={last}
		value={day}
		onchange={(e: Event) => open((e.currentTarget as HTMLInputElement).value)}
	/>
	<Button
		variant="outline"
		class="size-12 shrink-0"
		aria-label={m.day_next()}
		disabled={day >= last}
		onclick={() => open(addDays(day, 1))}
	>
		<ChevronRight aria-hidden="true" class="size-6" />
	</Button>
</div>
