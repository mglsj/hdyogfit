<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { m } from '#lib/paraglide/messages.js';
	import type { ClassMarking } from '#lib/server/services/attendance.ts';
	import type { StudioClass } from '#lib/server/services/schedule.ts';
	import ClassCard from './ClassCard.svelte';

	let {
		session,
		memberCount,
		date,
		editable = true
	}: {
		session: StudioClass & { marking: ClassMarking };
		memberCount?: number;
		/** An earlier day; left out for today. */
		date?: string;
		/** Off when the class can only be looked at. */
		editable?: boolean;
	} = $props();

	const corner =
		'pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground';
</script>

<!-- A class that opens its attendance: an arrow to mark it, a pencil once it is marked. -->
{#if session.status === 'cancelled'}
	<ClassCard {session} {memberCount} />
{:else}
	<a
		href="/attendance/{session.batchId}{date ? `?date=${date}` : ''}"
		class="press-card relative block rounded-xl"
	>
		<ClassCard {session} {memberCount} marking={session.marking} class="pr-12" />
		{#if session.marking.finished && editable}
			<span class="sr-only">{m.class_edit()}</span>
			<Pencil aria-hidden="true" class="{corner} size-5" />
		{:else}
			<ChevronRight aria-hidden="true" class="{corner} size-6" />
		{/if}
	</a>
{/if}
