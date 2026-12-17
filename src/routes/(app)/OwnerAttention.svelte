<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { decideMark, decideRenewal, getAttention } from './billing.remote';

	const attention = $derived(await getAttention());
	let waiving = $state<string | null>(null);
	let reason = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		problem = null;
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

{#if attention}
	{#if attention.renewalReviews.length || attention.markReviews.length}
		<Section title={m.home_decide()}>
			{#if problem}
				<Alert.Root variant="destructive">
					<Alert.Description>{problem}</Alert.Description>
				</Alert.Root>
			{/if}
			{#each attention.renewalReviews as r (r.id)}
				<div class="flex flex-col gap-3 rounded-xl border bg-card p-4">
					<div>
						<a href="/members/{r.memberId}" class="text-lg font-medium underline">{r.fullName}</a>
						<p class="text-muted-foreground">
							{m.home_came_after_expiry({ date: formatDate(r.date) })}
						</p>
					</div>
					{#if waiving === r.id}
						<label class="flex flex-col gap-2">
							<span>{m.renew_waive_reason()}</span>
							<Input
								type="text"
								autocomplete="off"
								enterkeyhint="done"
								name="waiverReason"
								class="min-h-12 text-base"
								bind:value={reason}
							/>
						</label>
						<div class="paired-grid grid gap-2">
							<Button variant="outline" size="lg" onclick={() => (waiving = null)}>
								{m.cancel()}
							</Button>
							<Button
								size="lg"
								disabled={busy || !reason.trim()}
								onclick={() =>
									act(() => decideRenewal({ reviewId: r.id, decision: 'waive', reason }))}
							>
								{m.renew_waive()}
							</Button>
						</div>
					{:else}
						<div class="grid gap-2 @lg:grid-cols-2">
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
								onclick={() => act(() => decideRenewal({ reviewId: r.id, decision: 'restart' }))}
							>
								{m.renew_restart()}
							</Button>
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
				</div>
			{/each}
			{#each attention.markReviews as r (r.id)}
				<div class="flex flex-col gap-3 rounded-xl border bg-card p-4">
					<div>
						<a href="/members/{r.memberId}" class="text-lg font-medium underline">{r.fullName}</a>
						<p class="text-muted-foreground">{markText(r)}</p>
					</div>
					<div class="paired-grid grid gap-2">
						<Button
							size="lg"
							disabled={busy}
							onclick={() => act(() => decideMark({ reviewId: r.id, decision: 'apply' }))}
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
				</div>
			{/each}
		</Section>
	{/if}

	{#snippet people(title: string, list: { id: string; fullName: string; note: string }[])}
		{#if list.length}
			<Section {title}>
				<ul class="flex flex-col divide-y rounded-xl border bg-card">
					{#each list as person (person.id)}
						<li>
							<a
								href="/members/{person.id}"
								class="flex min-h-14 flex-col justify-center px-4 py-2"
							>
								<span class="text-base font-medium">{person.fullName}</span>
								<span class="text-sm text-muted-foreground">{person.note}</span>
							</a>
						</li>
					{/each}
				</ul>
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
