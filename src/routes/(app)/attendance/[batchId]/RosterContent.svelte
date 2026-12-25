<script lang="ts">
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Toggle } from '#lib/components/ui/toggle/index.js';
	import { getAbortSignal, onMount } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { canReadCopy } from '#lib/attendance/device.ts';
	import { keepPage } from '#lib/attendance/pages.ts';
	import { phoneStore, readCache, rosterKey, writeCache } from '#lib/attendance/queue.ts';
	import { applyOutcomes, forgetDeniedRoster } from '#lib/attendance/roster.ts';
	import { formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { getRoster, searchVisitors } from '../attendance.remote';
	import { attendanceSync } from '../sync.svelte';
	import type { PageProps } from './$types';

	type Roster = Awaited<ReturnType<typeof getRoster>>;
	type Entry = Roster['entries'][number];
	type Visitor = Awaited<ReturnType<typeof searchVisitors>>[number];

	let {
		data,
		params,
		day,
		today,
		moved,
		onday,
		onname
	}: PageProps & {
		/** An earlier day being corrected; left out for today. */
		day: string | undefined;
		today: string;
		/** Midnight passed on this screen: ask for the new day by date, not for the old answer again. */
		moved: boolean;
		/** The list turned out to be for another day than this screen shows. */
		onday: (date: string) => void;
		/** Tells the page which class this is, once known. */
		onname: (name: string) => void;
	} = $props();

	// The roster is fetched in the browser only, so the page itself holds no member data
	// and can be kept for opening offline.
	const sync = $derived(attendanceSync(data.userId));

	const query = $derived(
		getRoster({ batchId: params.batchId, date: day ?? (moved ? today : undefined) })
	);
	const result = $derived(await readRoster(query, params.batchId, day, getAbortSignal()));
	let roster = $derived(result.roster);
	const fromCopy = $derived(result.fromCopy);
	let problem = $derived(result.problem);

	// Only the latest date or refresh may write through to the offline copy.
	async function readRoster(
		resource: ReturnType<typeof getRoster>,
		batchId: string,
		asked: string | undefined,
		// From getAbortSignal() when read reactively; reload() passes its own, as
		// getAbortSignal throws outside a reaction (after an await in a handler).
		signal: AbortSignal,
		refresh = false
	) {
		const userId = data.userId;
		const cacheKey = rosterKey(userId, batchId, asked ?? today);
		const cached = () => (canReadCopy(userId) ? readCache<Roster>(phoneStore, cacheKey) : null);
		// A failed network request can take seconds even in airplane mode.
		// Subscribe to the online event on this fast path so reconnecting
		// starts the live query, even when the queue is empty.
		if (!navigator.onLine && !sync.online) {
			const copy = cached();
			if (copy) return { roster: copy, fromCopy: true, problem: null };
		}
		// Replay acknowledgements that arrive after this request started.
		const updates: ((value: Roster) => Roster)[] = [];
		const unsubscribe = sync.onSynced((marks, outcomes) => {
			updates.push((value) => ({
				...value,
				entries: applyOutcomes(value.session.id, value.entries, marks, outcomes).entries
			}));
		});
		signal.addEventListener('abort', unsubscribe, { once: true });
		try {
			if (refresh) await resource.refresh();
			const fresh = updates.reduce((value, update) => update(value), await resource);
			if (!signal.aborted && !sync.stopped)
				writeCache(phoneStore, rosterKey(userId, batchId, fresh.session.date), fresh);
			return { roster: fresh, fromCopy: false, problem: null };
		} catch (e) {
			const status = (e as { status?: number }).status;
			if (status === 401 || status === 403)
				forgetDeniedRoster(phoneStore, userId, cacheKey, status);
			// An explicit access denial must never reveal a previously cached roster.
			if (status && status < 500)
				return {
					roster: null,
					fromCopy: false,
					problem: (e as { body?: { message?: string } }).body?.message ?? m.something_wrong()
				};
			const copy = cached();
			return { roster: copy, fromCopy: !!copy, problem: copy ? null : m.attendance_no_copy() };
		} finally {
			signal.removeEventListener('abort', unsubscribe);
			unsubscribe();
		}
	}

	/**
	 * Fetches the roster again and shows it. Refreshing the query alone doesn't redraw
	 * this page: the roster is read through readRoster, which merges pending ticks.
	 */
	async function reload() {
		const resource = query;
		const asked = day;
		const next = await readRoster(
			resource,
			params.batchId,
			asked,
			new AbortController().signal,
			true
		);
		// The owner may have opened another day meanwhile: never show that day this roster.
		if (resource !== query || sync.stopped) return;
		if (!next.fromCopy) {
			roster = next.roster;
			problem = next.problem;
		}
	}

	$effect(() => {
		if (roster) onname(roster.session.batchName);
	});

	// Around midnight the phone's clock and the server can disagree about which day it is: a tick must never land on another day than the one shown.
	$effect(() => {
		if (!roster || day || fromCopy) return;
		const { date } = roster.session;
		// Once moved, the day was asked for by date; the old list can still be here for a moment.
		if (date > today || (date < today && !moved)) onday(date);
	});

	onMount(() => {
		// Not location: during an in-app navigation it can still show the previous page.
		if (roster && !fromCopy) void keepPage(`/attendance/${params.batchId}`);
		const unsubscribe = sync.onSynced((marks, outcomes) => {
			if (!roster || !marks.some((q) => q.sessionId === roster?.session.id)) return;
			const { entries, refresh } = applyOutcomes(
				roster.session.id,
				roster.entries,
				marks,
				outcomes
			);
			roster = { ...roster, entries };
			if (refresh) void reload().catch(() => {});
		});
		const timer = setInterval(() => {
			if (!document.hidden && sync.online && !sync.sending && !query.loading)
				void reload().catch(() => {});
		}, 5 * 60_000);
		return () => {
			unsubscribe?.();
			clearInterval(timer);
			clearTimeout(searchTimer);
		};
	});

	const pending = $derived.by(() => {
		const sessionId = roster?.session.id;
		return new Map(sync.queue.filter((q) => q.sessionId === sessionId).map((q) => [q.memberId, q]));
	});

	/** What the screen shows: this phone's unsent tick wins over the last known state. */
	function shown(entry: Entry): 'present' | 'absent' | null {
		const queued = pending.get(entry.memberId);
		if (queued) return queued.intended;
		return entry.here ? entry.status : null;
	}

	/** Visitors ticked on this phone who aren't on the roster yet. */
	const memberIds = $derived(new Set(roster?.entries.map((e) => e.memberId)));
	const queuedVisitors = $derived(
		[...pending.values()].filter((q) => q.intended === 'present' && !memberIds.has(q.memberId))
	);

	const open = $derived(roster?.session.status === 'open');
	/** Owners can still correct a class after it was finished. */
	const correcting = $derived(data.role === 'owner' && roster?.session.status === 'closed');
	const presentCount = $derived(
		(roster?.entries.filter((e) => shown(e) === 'present').length ?? 0) + queuedVisitors.length
	);
	const totalCount = $derived((roster?.entries.length ?? 0) + queuedVisitors.length);

	function toggle(entry: Entry) {
		if (!roster) return;
		sync.mark({
			date: roster.session.date,
			batchId: params.batchId,
			sessionId: roster.session.id,
			memberId: entry.memberId,
			intended: shown(entry) === 'present' ? 'absent' : 'present',
			baseVersion: entry.version,
			correction: data.role === 'owner' && roster.session.status === 'closed',
			fullName: entry.fullName
		});
	}

	// Someone from another batch.
	let search = $state('');
	let term = $state('');
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	function onSearch(event: Event & { currentTarget: HTMLInputElement }) {
		clearTimeout(searchTimer);
		const value = event.currentTarget.value.trim();
		if (value.length < 2) {
			term = '';
			return;
		}
		searchTimer = setTimeout(() => {
			term = value;
		}, 300);
	}
	const visitors = $derived(
		term && roster
			? await searchVisitors({ sessionId: roster.session.id, search: term }).catch(() => [])
			: []
	);
	function addVisitor(visitor: Visitor) {
		if (!roster) return;
		sync.mark({
			date: roster.session.date,
			batchId: params.batchId,
			sessionId: roster.session.id,
			memberId: visitor.id,
			intended: 'present',
			baseVersion: visitor.version,
			correction: data.role === 'owner' && roster.session.status === 'closed',
			category: visitor.category,
			fullName: visitor.fullName
		});
		search = '';
		clearTimeout(searchTimer);
		term = '';
	}

	// Finishing the class.
	let confirmFinish = $state(false);
	let finishing = $state(false);
	async function finish() {
		if (!roster) return;
		finishing = true;
		try {
			await sync.finish(roster.session.id);
			confirmFinish = false;
			// Show the finished class straight away from a fresh copy.
			await reload();
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			finishing = false;
		}
	}
</script>

{#if roster}
	<p class="mb-3 text-muted-foreground">
		{formatTime(roster.session.startTime)} – {formatTime(roster.session.endTime)}
		· {open ? m.attendance_open() : m.attendance_done()}
	</p>
{/if}

{#if !sync.online}
	<Alert.Root class="mb-4">
		<Alert.Description class="text-base">
			{fromCopy ? m.attendance_offline_copy() : m.attendance_offline()}
		</Alert.Description>
	</Alert.Root>
{/if}

{#if problem}
	<Alert.Root class="mb-4">
		<Alert.Description class="text-base">{problem}</Alert.Description>
	</Alert.Root>
{/if}

{#if roster}
	{#if roster.session.status === 'cancelled'}
		<Alert.Root><Alert.Description>{m.attendance_cancelled_today()}</Alert.Description></Alert.Root>
	{:else}
		<p aria-live="polite" class="mb-2 text-lg font-medium">
			{m.attendance_count({ present: presentCount, total: totalCount })}
		</p>

		<Item.Group class="flex flex-col gap-2">
			{#each roster.entries as entry (entry.memberId)}
				{@const state = shown(entry)}
				<Item.Root role="listitem" class="border-0 p-0 text-base">
					{#if entry.elsewhere}
						<div
							class="flex min-h-16 w-full items-center gap-3 rounded-xl border bg-muted px-4 py-3"
						>
							<span class="flex-1 text-lg">{entry.fullName}</span>
							<span class="text-muted-foreground">
								{m.attendance_came_to({ batch: entry.elsewhere })}
							</span>
						</div>
					{:else}
						<Toggle
							type="button"
							bind:pressed={() => state === 'present', () => toggle(entry)}
							class={cn(
								'flex h-auto min-h-16 w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left whitespace-normal transition-[background-color,border-color,scale] duration-150 motion-safe:active:scale-[0.99]',
								state === 'present'
									? 'border-primary aria-pressed:bg-primary/10'
									: 'border-border bg-card hover:bg-muted'
							)}
						>
							<span class="flex flex-1 flex-col">
								<span class="text-lg font-medium">{entry.fullName}</span>
								<span class="flex flex-wrap gap-1">
									{#if entry.visitor}<Badge variant="secondary">
											{m.attendance_visitor()}
										</Badge>{/if}
									{#if entry.renewal === 'soon'}<Badge variant="outline">
											{m.attendance_renewal_soon()}
										</Badge>{/if}
									{#if entry.renewal === 'expired'}<Badge variant="destructive">
											{m.attendance_renewal_expired()}
										</Badge>{/if}
									{#if entry.renewal === 'no_plan' && data.role === 'owner'}<Badge
											variant="destructive"
										>
											{m.attendance_no_plan()}
										</Badge>{/if}
									{#if state === 'absent'}<span class="text-sm text-muted-foreground">
											{m.attendance_absent()}
										</span>{/if}
								</span>
							</span>
							<span
								class={cn(
									'flex size-11 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-150',
									state === 'present'
										? 'border-primary bg-primary text-primary-foreground'
										: 'border-muted-foreground/40'
								)}
							>
								<Check
									aria-hidden="true"
									class={cn(
										'size-7 transition-[scale,opacity] duration-150',
										state !== 'present' && 'opacity-0 motion-safe:scale-75'
									)}
									strokeWidth={3}
								/>
							</span>
							<span class="sr-only">
								{state === 'present' ? m.attendance_here() : m.attendance_not_marked()}
							</span>
						</Toggle>
					{/if}
				</Item.Root>
			{/each}
			{#each queuedVisitors as q (q.opId)}
				<Item.Root role="listitem" class="border-0 p-0">
					<div
						class="flex min-h-16 w-full items-center gap-3 rounded-xl border-2 border-primary bg-primary/10 px-4 py-3"
					>
						<span class="flex flex-1 flex-col">
							<span class="text-lg font-medium">{q.fullName}</span>
							<Badge variant="secondary" class="self-start">{m.attendance_visitor()}</Badge>
						</span>
						<span
							class="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"
						>
							<Check aria-hidden="true" class="size-7" strokeWidth={3} />
						</span>
					</div>
				</Item.Root>
			{/each}
		</Item.Group>

		{#if (open || correcting) && !fromCopy}
			<section class="mt-6 rounded-xl border p-4">
				<Field.Label
					for="visitor-search"
					class="mb-2 flex items-center gap-2 text-base font-medium"
				>
					<UserPlus aria-hidden="true" class="size-5" />
					{day || correcting ? m.attendance_add_title() : m.attendance_visitor_title()}
				</Field.Label>
				<Input
					name="visitor-search"
					type="search"
					inputmode="search"
					spellcheck={false}
					autocapitalize="none"
					autocorrect="off"
					enterkeyhint="search"
					id="visitor-search"
					class="min-h-12 text-base"
					placeholder={m.attendance_visitor_search()}
					autocomplete="off"
					bind:value={search}
					oninput={onSearch}
				/>
				{#if visitors.length}
					<Item.Group class="mt-2 flex flex-col gap-1">
						{#each visitors as visitor (visitor.id)}
							<Item.Root role="listitem" class="border-0 p-0">
								<Button
									variant="outline"
									size="xl"
									class="w-full justify-start"
									onclick={() => addVisitor(visitor)}
								>
									<UserPlus aria-hidden="true" data-icon="inline-start" />
									{visitor.fullName}
								</Button>
							</Item.Root>
						{/each}
					</Item.Group>
				{:else if term && term === search.trim()}
					<Empty.Root class="border p-4">
						<Empty.Header>
							<Empty.Description class="text-base">{m.attendance_visitor_none()}</Empty.Description>
						</Empty.Header>
					</Empty.Root>
				{/if}
			</section>
		{/if}

		{#if open}
			<div class="mt-6">
				{#if pending.size}
					<p class="mb-2 text-muted-foreground">{m.attendance_finish_wait()}</p>
				{/if}
				<Button
					size="xl"
					class="w-full"
					disabled={pending.size > 0 || fromCopy}
					onclick={() => (confirmFinish = true)}
				>
					{m.attendance_finish()}
				</Button>
			</div>
		{:else if roster.session.status === 'closed'}
			<p class="mt-6 text-muted-foreground">
				{correcting ? m.attendance_finished_owner() : m.attendance_finished()}
			</p>
		{/if}
	{/if}
{/if}

<AlertDialog.Root bind:open={confirmFinish}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.attendance_finish_title()}</AlertDialog.Title>
			<AlertDialog.Description class="text-base">
				{m.attendance_finish_body()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action class="min-h-12" onclick={finish} disabled={finishing}>
				{m.attendance_finish()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
