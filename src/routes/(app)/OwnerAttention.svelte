<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Section from '#lib/components/app/Section.svelte';
	import { dayList } from '#lib/components/app/money.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { decideMark, decideRenewal, getAttention, waivePlanless } from './billing.remote';

	const attention = $derived(await getAttention());
	let waiving = $state<string | null>(null);
	let reason = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);
	let changedReview = $state<string | null>(null);

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		problem = null;
		changedReview = null;
		try {
			await fn();
			waiving = null;
			reason = '';
		} catch (e) {
			problem = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			busy = false;
		}
	}

	const markText = (r: { intended: string; date: string; detail: string | null }) => {
		const what =
			r.intended === 'present'
				? m.mark_review_present({ date: formatDate(r.date) })
				: m.mark_review_absent({ date: formatDate(r.date) });
		const why = (
			{
				late_after_close: m.mark_review_late,
				late_sync: m.mark_review_late_sync,
				present_in_another_class: m.mark_review_elsewhere,
				not_eligible: m.mark_review_not_eligible
			}[r.detail ?? ''] ?? m.mark_review_changed
		)();
		return `${what}, ${why}`;
	};
</script>

{#snippet waiver(id: string, waive: () => Promise<unknown>)}
	<Field.Field>
		<Field.Label for="waiver-{id}">{m.renew_waive_reason()}</Field.Label>
		<Textarea
			autocomplete="off"
			enterkeyhint="done"
			id="waiver-{id}"
			name="waiverReason"
			class="min-h-12 text-base"
			bind:value={reason}
		/>
	</Field.Field>
	<div class="paired-grid grid gap-2">
		<Button variant="outline" size="lg" onclick={() => (waiving = null)}>{m.cancel()}</Button>
		<Button size="lg" disabled={busy || !reason.trim()} onclick={() => act(waive)}>
			{m.renew_waive()}
		</Button>
	</div>
{/snippet}

{#if attention}
	{#if attention.planless.length || attention.renewalReviews.length || attention.markReviews.length}
		<Section title={m.home_decide()}>
			{#if problem}
				<Alert.Root variant="destructive">
					<Alert.Description>{problem}</Alert.Description>
				</Alert.Root>
			{/if}
			{#each attention.planless as p (p.memberId)}
				<Card.Root size="sm" class="text-base">
					<Card.Content class="flex flex-col gap-3">
						<div>
							<Button
								variant="link"
								href="/members/{p.memberId}"
								class="min-h-12 px-0 text-lg underline"
							>
								{p.fullName}
							</Button>
							<!-- Every day by name before letting them go: exactly these are let go. -->
							<p class="text-muted-foreground">
								{m.home_came_without_plan({ dates: dayList(p.dates, waiving === p.memberId) })}
							</p>
						</div>
						{#if waiving === p.memberId}
							{@render waiver(p.memberId, () =>
								waivePlanless({ memberId: p.memberId, dates: p.dates, reason })
							)}
						{:else}
							<div class="paired-grid grid gap-2">
								<Button size="lg" href="/members/{p.memberId}/plan">{m.plan_set_up()}</Button>
								<Button
									size="lg"
									variant="ghost"
									disabled={busy}
									onclick={() => (waiving = p.memberId)}
								>
									{m.renew_waive()}
								</Button>
							</div>
						{/if}
					</Card.Content>
				</Card.Root>
			{/each}
			{#each attention.renewalReviews as r (r.id)}
				<Card.Root size="sm" class="text-base">
					<Card.Content class="flex flex-col gap-3">
						<div>
							<Button
								variant="link"
								href="/members/{r.memberId}"
								class="min-h-12 px-0 text-lg underline"
							>
								{r.fullName}
							</Button>
							<p class="text-muted-foreground">
								{m.home_came_after_expiry({ date: formatDate(r.date) })}
							</p>
						</div>
						{#if waiving === r.id}
							{@render waiver(r.id, () =>
								decideRenewal({ reviewId: r.id, decision: 'waive', reason })
							)}
						{:else}
							<div class="grid gap-2 @lg:grid-cols-2">
								{#if !r.planEnded}
									<Button
										size="lg"
										disabled={busy}
										onclick={() =>
											act(() => decideRenewal({ reviewId: r.id, decision: 'renew_from_expiry' }))}
									>
										{m.renew_from_expiry()}
									</Button>
									<Button
										size="lg"
										variant="outline"
										disabled={busy}
										onclick={() =>
											act(() => decideRenewal({ reviewId: r.id, decision: 'restart' }))}
									>
										{m.renew_restart()}
									</Button>
								{/if}
								<Button
									size="lg"
									variant="outline"
									disabled={busy}
									onclick={() =>
										act(() => decideRenewal({ reviewId: r.id, decision: 'charge_once' }))}
								>
									{m.renew_charge_once()}
								</Button>
								<Button size="lg" variant="ghost" disabled={busy} onclick={() => (waiving = r.id)}>
									{m.renew_waive()}
								</Button>
							</div>
						{/if}
					</Card.Content>
				</Card.Root>
			{/each}
			{#each attention.markReviews as r (r.id)}
				<Card.Root size="sm" class="text-base">
					<Card.Content class="flex flex-col gap-3">
						<div>
							<Button
								variant="link"
								href="/members/{r.memberId}"
								class="min-h-12 px-0 text-lg underline"
							>
								{r.fullName}
							</Button>
							<p class="text-muted-foreground">{markText(r)}</p>
							<p>
								{#if !r.current}
									{m.mark_now_none()}
								{:else if r.current.status === 'present'}
									{m.mark_now_present({ batch: r.current.batchName })}
								{:else}
									{m.mark_now_absent({ batch: r.current.batchName })}
								{/if}
							</p>
							{#if changedReview === r.id}
								<p role="alert" class="text-destructive">{m.err_attendance_changed()}</p>
							{/if}
						</div>
						<div class="paired-grid grid gap-2">
							<Button
								size="lg"
								disabled={busy}
								onclick={() =>
									act(async () => {
										const result = await decideMark({
											reviewId: r.id,
											decision: 'apply',
											seenVersion: r.current?.version ?? 0
										});
										if (result.problem === 'attendance_changed') changedReview = r.id;
									})}
							>
								{m.mark_apply()}
							</Button>
							<Button
								size="lg"
								variant="outline"
								disabled={busy}
								onclick={() => act(() => decideMark({ reviewId: r.id, decision: 'dismiss' }))}
							>
								{m.mark_dismiss()}
							</Button>
						</div>
					</Card.Content>
				</Card.Root>
			{/each}
		</Section>
	{/if}

	{#snippet people(title: string, list: { id: string; fullName: string; note: string }[])}
		{#if list.length}
			<Section {title}>
				<Item.Group class="gap-0 divide-y rounded-xl border bg-card">
					{#each list as person (person.id)}
						<Item.Root role="listitem" class="border-0 p-0 text-base">
							<a
								href="/members/{person.id}"
								class="flex min-h-14 w-full flex-col justify-center px-4 py-2"
							>
								<span class="text-base font-medium">{person.fullName}</span>
								<span class="text-sm text-muted-foreground">{person.note}</span>
							</a>
						</Item.Root>
					{/each}
				</Item.Group>
			</Section>
		{/if}
	{/snippet}

	{@render people(
		m.home_renewals(),
		attention.renewals.map((p) => ({
			...p,
			note: m.home_renews_on({ date: formatDate(p.renewsOn) })
		}))
	)}
	{@render people(
		m.home_absent_streak(),
		attention.absentStreak.map((p) => ({ ...p, note: '' }))
	)}
	{@render people(
		m.home_inactive(),
		attention.inactive.map((p) => ({
			...p,
			note: p.lastVisit ? m.home_last_visit({ date: formatDate(p.lastVisit) }) : m.home_never_came()
		}))
	)}
{/if}
