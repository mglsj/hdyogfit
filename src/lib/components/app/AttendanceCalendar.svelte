<script lang="ts" module>
	export type AttendanceDay = {
		date: string;
		status: 'present' | 'absent' | 'expected' | 'closed' | 'none';
		batchName: string | null;
	};
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import CalendarOff from '@lucide/svelte/icons/calendar-off';
	import Ban from '@lucide/svelte/icons/ban';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import { parseDate, type DateValue } from '@internationalized/date';
	import { Calendar as CalendarPrimitive } from 'bits-ui';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import { formatDate } from '#lib/format.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	let {
		month,
		today,
		last = today,
		days,
		onMonth,
		onPick
	}: {
		/** YYYY-MM */
		month: string;
		today: string;
		/** The latest day to look at, when that is after today. */
		last?: string;
		/** Left out while the month is loading: the calendar shows, its marks follow. */
		days?: AttendanceDay[];
		onMonth: (month: string) => void;
		/** Owners: called with a day, up to the last one, to change it. Leave out for a read-only calendar. */
		onPick?: (date: string) => void;
	} = $props();

	const byDate = $derived(new Map(days?.map((d) => [d.date, d])));
	const placeholder = $derived(parseDate(`${month}-01`));
	const maxValue = $derived(parseDate(last));

	type Look = { label: () => string; class: string; icon: typeof Check | null };
	function look(day: AttendanceDay | undefined): Look {
		switch (day?.status) {
			case 'present':
				return {
					label: m.attcal_came,
					class: 'bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100',
					icon: Check
				};
			case 'absent':
				if (day.date > today)
					return {
						label: m.teacher_on_leave,
						class: 'border border-rose-400 text-rose-950 dark:text-rose-100',
						icon: CalendarOff
					};
				return {
					label: m.attcal_missed,
					class: 'bg-rose-100 text-rose-950 dark:bg-rose-950 dark:text-rose-100',
					icon: X
				};
			case 'closed':
				return { label: m.attcal_closed, class: 'bg-muted text-muted-foreground', icon: Ban };
			case 'expected':
				return day.date > today
					? { label: m.attcal_upcoming, class: 'border border-dashed', icon: null }
					: {
							label: m.attcal_not_marked,
							class: 'border border-dashed border-amber-500',
							icon: CircleDashed
						};
			default:
				return { label: m.attcal_no_class, class: 'text-muted-foreground', icon: null };
		}
	}

	const legend = [
		{ status: 'present', label: m.attcal_came },
		{ status: 'absent', label: m.attcal_missed },
		{ status: 'closed', label: m.attcal_closed },
		{ status: 'expected', label: m.attcal_not_marked }
	] as const;

	function changeMonth(value: DateValue | undefined) {
		if (!value) return;
		const next = value.toString().slice(0, 7);
		if (next !== month) onMonth(next);
	}

	/** Cleared after every tap, so tapping the same day again opens it again. */
	let chosen = $state<DateValue | undefined>(undefined);
	function pick(value: DateValue | undefined) {
		if (!value) return;
		onPick?.(value.toString());
		queueMicrotask(() => (chosen = undefined));
	}
</script>

<div class="flex flex-col gap-3">
	<Calendar
		type="single"
		bind:value={chosen}
		{placeholder}
		onPlaceholderChange={changeMonth}
		onValueChange={pick}
		{maxValue}
		readonly={!onPick}
		locale={getLocale() === 'hi' ? 'hi-IN' : 'en-IN'}
		weekdayFormat="short"
		fixedWeeks
		class="w-full min-w-0 rounded-xl border bg-card p-1 [--cell-size:3rem] [&_[data-calendar-header]]:h-auto [&_[data-calendar-header]]:min-h-12 [&_[data-calendar-heading]]:text-center [&_[data-calendar-heading]]:wrap-anywhere [&_td]:h-auto [&_th]:wrap-anywhere [&_tr>*]:min-w-0 [&_tr>*]:flex-1"
	>
		{#snippet day({ day: date, outsideMonth }: { day: DateValue; outsideMonth: boolean })}
			{@const iso = date.toString()}
			{@const info = outsideMonth ? undefined : byDate.get(iso)}
			{@const style = look(info)}
			{@const label = m.attcal_day({
				date: formatDate(iso, { year: undefined }),
				status: days ? style.label() : m.loading()
			})}
			<CalendarPrimitive.Day
				class={cn(
					'flex min-h-(--cell-size) w-full flex-col items-center justify-center gap-0.5 rounded-lg text-sm leading-none select-none',
					'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
					'data-[disabled]:opacity-40',
					onPick &&
						iso <= last &&
						!outsideMonth &&
						'cursor-pointer hover:ring-2 hover:ring-ring/40',
					iso === today && 'font-bold underline underline-offset-2',
					!days && 'text-muted-foreground motion-safe:animate-pulse',
					outsideMonth ? 'invisible' : style.class
				)}
			>
				{#snippet child({ props })}
					<!-- Our label last, so a screen reader hears what happened that day, not only the date. -->
					<div {...props} aria-label={label}>
						{date.day}
						{#if style.icon}
							<style.icon class="size-3.5" aria-hidden="true" />
						{/if}
					</div>
				{/snippet}
			</CalendarPrimitive.Day>
		{/snippet}
	</Calendar>

	<ul class="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-hidden="true">
		{#each legend as item (item.status)}
			{@const style = look({ date: '0000-00-00', status: item.status, batchName: null })}
			<li class="flex items-center gap-2">
				<span class={cn('flex size-6 items-center justify-center rounded-md', style.class)}>
					{#if style.icon}<style.icon aria-hidden="true" class="size-3.5" />{/if}
				</span>
				{item.label()}
			</li>
		{/each}
	</ul>
</div>
