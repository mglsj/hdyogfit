<script lang="ts">
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Toggle } from '#lib/components/ui/toggle/index.js';
	import { onMount, untrack } from 'svelte';
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Check from '@lucide/svelte/icons/check';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { readCache, rosterKey, writeCache } from '#lib/attendance/queue.ts';
	import { applyOutcomes } from '#lib/attendance/roster.ts';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatDate, formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { closeClass, getRoster, searchVisitors } from '../attendance.remote';
	import { attendanceSync } from '../sync.svelte';
	import type { PageProps } from './$types';

	type Roster = Awaited<ReturnType<typeof getRoster>>;
	type Entry = Roster['entries'][number];
	type Visitor = Awaited<ReturnType<typeof searchVisitors>>[number];

	let { data, params }: PageProps = $props();

	// The roster is fetched in the browser only, so the page itself holds no member data
	// and can be kept for opening offline.
	const sync = $derived(browser ? attendanceSync(data.userId) : null);
	let roster = $state.raw<Roster | null>(null);
	let fromCopy = $state(false);
	let problem = $state<string | null>(null);
	let loading = $state(true);

	const today = studioToday();
	/** Owners may open an earlier day's class to correct it; everyone else takes today's. */
	const day = $derived.by(() => {
		const asked = page.url.searchParams.get('date');
		return data.role === 'owner' && asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < today
			? asked
			: undefined;
	});

	function openDay(event: Event) {
		const value = (event.currentTarget as HTMLInputElement).value;
		if (!value || value > today) return;
		void goto(value === today ? '?' : `?date=${value}`, { replace: true, reset: false });
	}

	/** Each load's number: only the newest may change the screen (an owner may switch days). */
	let loadCount = 0;

	/** Fetches the roster; `again` skips the copy the app already holds. */
	async function load(again = false) {
		const ticket = ++loadCount;
		const current = () => ticket === loadCount;
		const asked = day;
		// Replay acknowledgements that arrive after this request started.
		const updates: ((value: Roster) => Roster)[] = [];
		const unsubscribe = sync?.onSynced((marks, outcomes) => {
			updates.push((value) => ({
				...value,
				entries: applyOutcomes(value.session.id, value.entries, marks, outcomes).entries
			}));
		});
		try {
			const query = getRoster({ batchId: params.batchId, date: asked });
			if (again) await query.refresh();
			const fresh = updates.reduce((value, update) => update(value), await query);
			if (!current()) return;
			roster = fresh;
			fromCopy = false;
			problem = null;
			writeCache(localStorage, rosterKey(data.userId, params.batchId, fresh.session.date), fresh);
			if (!again) keepPageForOffline();
		} catch (e) {
			if (!current()) return;
			const status = (e as { status?: number }).status;
			if (status && status < 500) {
				problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
			} else {
				const copy = readCache<Roster>(
					localStorage,
					rosterKey(data.userId, params.batchId, asked ?? today)
				);
				if (copy) {
					roster = copy;
					fromCopy = true;
				} else {
					problem = m.attendance_no_copy();
				}
			}
		} finally {
			unsubscribe?.();
			if (current()) loading = false;
		}
	}

	/**
	 * Opening a class from the list is an in-app navigation the service worker never sees,
	 * so store this page (which holds no member data) for opening offline later.
	 */
	function keepPageForOffline() {
		void globalThis.caches
			?.open('pages')
			// Not location: during an in-app navigation it can still show the previous page.
			.then((cache) => cache.add(`/attendance/${params.batchId}`))
			.catch(() => {});
	}

	onMount(() => {
		const unsubscribe = sync?.onSynced((marks, outcomes) => {
			if (!roster || !marks.some((q) => q.sessionId === roster?.session.id)) return;
			const { entries, refresh } = applyOutcomes(
				roster.session.id,
				roster.entries,
				marks,
				outcomes
			);
			roster = { ...roster, entries };
			if (refresh) void load(true);
		});
		const timer = setInterval(() => {
			if (!document.hidden && sync?.online && !sync.sending && !loading) void load(true);
		}, 5 * 60_000);
		return () => {
			unsubscribe?.();
			clearInterval(timer);
			loadCount++;
		};
	});

	// Loads on opening, and again when an owner picks another day.
	$effect(() => {
		void day;
		void params.batchId;
		// Only the class and day decide when to load; the request's own state must not restart it.
		untrack(() => {
			loading = true;
			roster = null;
			void load();
		});
	});

	const pending = $derived.by(() => {
		const sessionId = roster?.session.id;
		return new Map(
			sync?.queue.filter((q) => q.sessionId === sessionId).map((q) => [q.memberId, q])
		);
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
	const presentCount = $derived(
		(roster?.entries.filter((e) => shown(e) === 'present').length ?? 0) + queuedVisitors.length
	);
	const totalCount = $derived((roster?.entries.length ?? 0) + queuedVisitors.length);

	function toggle(entry: Entry) {
		if (!roster || !sync) return;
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
	let visitors = $state<Visitor[]>([]);
	let searched = $state(false);
	let searchTimer: ReturnType<typeof setTimeout> | undefined;

	function onSearch() {
		clearTimeout(searchTimer);
		searched = false;
		if (search.trim().length < 2 || !roster) {
			visitors = [];
			return;
		}
		const sessionId = roster.session.id;
		searchTimer = setTimeout(() => void findVisitorsNow(sessionId), 300);
	}

	async function findVisitorsNow(sessionId: string) {
		try {
			visitors = await searchVisitors({ sessionId, search });
		} catch {
			visitors = [];
		}
		searched = true;
	}

	function addVisitor(visitor: Visitor) {
		if (!roster || !sync) return;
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
		visitors = [];
	}

	// Finishing the class.
	let confirmFinish = $state(false);
	let finishing = $state(false);
	async function finish() {
		if (!roster) return;
		finishing = true;
		try {
			await closeClass(roster.session.id);
			confirmFinish = false;
			await load(true);
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			finishing = false;
		}
	}

	const savedAt = $derived(
		sync?.lastSync
			? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
					sync.lastSync
				)
			: null
	);
</script>

<PageHeader title={roster?.session.batchName ?? m.attendance_title()} back="/attendance" />

{#if roster}
	<p class="-mt-3 mb-3 text-muted-foreground">
		{#if day}<span class="font-medium text-foreground">{formatDate(day)}</span> ·{/if}
		{formatTime(roster.session.startTime)} – {formatTime(roster.session.endTime)}
		· {open ? m.attendance_open() : m.attendance_done()}
	</p>
{/if}

{#if data.role === 'owner'}
	<div class="mb-4 flex flex-wrap items-center gap-3">
		<Label for="roster-day" class="text-base">{m.roster_other_day()}</Label>
		<Input
			name="roster-day"
			autocomplete="off"
			enterkeyhint="done"
			id="roster-day"
			type="date"
			class="min-h-11 w-auto text-base"
			max={today}
			value={day ?? today}
			onchange={openDay}
		/>
	</div>
{/if}

<!-- Is everything saved? Always visible, in plain words. -->
{#if sync}
	<div
		class={cn(
			'roster-status sticky top-(--page-header-h) z-20 mb-4 flex flex-wrap items-center gap-3 border-b px-4 py-3 md:mx-0 md:rounded-xl md:border',
			pending.size || !sync.online ? 'bg-amber-50 dark:bg-amber-950' : 'bg-background'
		)}
		role="status"
		aria-live="polite"
	>
		{#if !sync.online}<CloudOff aria-hidden="true" class="size-5 shrink-0" />{/if}
		<div class="flex-1 text-base">
			{#if sync.queue.length}
				<p class="font-medium">
					{sync.queue.length === 1
						? m.attendance_waiting_one()
						: m.attendance_waiting({ count: sync.queue.length })}
				</p>
			{:else}
				<p class="font-medium">{m.attendance_all_saved()}</p>
			{/if}
			{#if savedAt}<p class="text-sm text-muted-foreground">
					{m.attendance_saved_at({ time: savedAt })}
				</p>{/if}
		</div>
		{#if sync.queue.length}
			<Button variant="outline" size="lg" onclick={() => sync.flush()} disabled={sync.sending}>
				<RefreshCw
					aria-hidden="true"
					class={cn(sync.sending && 'animate-spin')}
					data-icon="inline-start"
				/>
				{m.attendance_send_now()}
			</Button>
		{/if}
	</div>
{/if}

{#if sync && !sync.online}
	<Alert.Root class="mb-4">
		<Alert.Description class="text-base">
			{fromCopy ? m.attendance_offline_copy() : m.attendance_offline()}
		</Alert.Description>
	</Alert.Root>
{/if}

{#if sync?.problems.length}
	<Alert.Root variant="destructive" class="mb-4">
		<Alert.Description class="flex flex-col gap-2 text-base">
			{#each sync.problems as p (p.opId)}
				<p>
					{p.result === 'review'
						? m.attendance_review({ name: p.fullName ?? '' })
						: p.detail === 'month_locked'
							? m.attendance_locked({ name: p.fullName ?? '' })
							: m.attendance_rejected({ name: p.fullName ?? '' })}
				</p>
			{/each}
			<Button variant="outline" class="self-start" onclick={() => sync.dismissProblems()}>
				{m.attendance_ok()}
			</Button>
		</Alert.Description>
	</Alert.Root>
{/if}

{#if problem}
	<Alert.Root class="mb-4">
		<Alert.Description class="text-base">{problem}</Alert.Description>
	</Alert.Root>
{/if}

{#if loading}
	<p role="status" class="flex items-center gap-2 text-muted-foreground">
		<Spinner aria-hidden="true" />{m.loading()}
	</p>
{:else if roster}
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
								'flex h-auto min-h-16 w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left whitespace-normal transition-colors active:scale-[0.99]',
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
									{#if state === 'absent'}<span class="text-sm text-muted-foreground">
											{m.attendance_absent()}
										</span>{/if}
								</span>
							</span>
							<span
								class={cn(
									'flex size-11 shrink-0 items-center justify-center rounded-full border-2',
									state === 'present'
										? 'border-primary bg-primary text-primary-foreground'
										: 'border-muted-foreground/40'
								)}
							>
								{#if state === 'present'}<Check
										aria-hidden="true"
										class="size-7"
										strokeWidth={3}
									/>{/if}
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

		{#if open && !fromCopy}
			<section class="mt-6 rounded-xl border p-4">
				<Field.Label
					for="visitor-search"
					class="mb-2 flex items-center gap-2 text-base font-medium"
				>
					<UserPlus aria-hidden="true" class="size-5" />
					{m.attendance_visitor_title()}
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
				{:else if searched}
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
			<p class="mt-6 text-muted-foreground">{m.attendance_finished()}</p>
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
