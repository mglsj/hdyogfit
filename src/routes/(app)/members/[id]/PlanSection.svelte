<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Section from '#lib/components/app/Section.svelte';
	import { coverageOn } from '#lib/domain/billing.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { formatDate } from '#lib/format.ts';
	import { dayList } from '#lib/components/app/money.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { type getMemberPlans, stopPlan } from '../../billing.remote';

	let { memberId, plans }: { memberId: string; plans: Awaited<ReturnType<typeof getMemberPlans>> } =
		$props();
	const plan = $derived(plans?.current ?? null);
	const partners = $derived(
		plan?.members.filter((x) => x.memberId !== memberId).map((x) => x.member.fullName) ?? []
	);
	const covered = $derived(plan && plans ? coverageOn(plan.periods, plans.today) : undefined);
	let confirmEnd = $state(false);
</script>

{#if plans}
	<Section title={m.plan_title()}>
		<div class="flex flex-col gap-2 rounded-xl border bg-card p-4 text-base">
			{#if plans.unplanned.length}
				<Alert.Root role="note" variant="destructive">
					<Alert.Description class="text-base">
						{m.home_came_without_plan({ dates: dayList(plans.unplanned) })}
					</Alert.Description>
				</Alert.Root>
			{/if}
			{#if plan}
				<p class="text-lg font-medium">
					{getLocale() === 'hi' ? plan.package.nameHi : plan.package.nameEn}
					· {plan.kind === 'monthly' ? m.plan_monthly() : m.plan_per_class()}
				</p>
				{#if partners.length}<p>{m.plan_with({ names: partners.join(', ') })}</p>{/if}
				{#if plan.customRatePaise !== null}<p>{formatRupees(plan.customRatePaise)}</p>{/if}
				<p class="text-muted-foreground">{m.plan_since({ date: formatDate(plan.startDate) })}</p>
				{#if plan.kind === 'monthly'}
					{#if covered}
						<p>{m.plan_paid_until({ date: formatDate(covered.to) })}</p>
					{:else if plan.periods.length}
						<Alert.Root role="note" variant="destructive">
							<Alert.Description class="text-base">
								{m.plan_ran_out({ date: formatDate(plan.periods.at(-1)!.to) })}
							</Alert.Description>
						</Alert.Root>
					{/if}
				{/if}
				<Button href="/members/{memberId}/plan" variant="outline" size="lg" class="mt-2">
					{m.plan_change()}
				</Button>
				{#if plan.endedOn}
					<p>{m.plan_ends_on({ date: formatDate(plan.endedOn) })}</p>
				{:else}
					<Button variant="destructive" size="lg" onclick={() => (confirmEnd = true)}>
						{m.plan_end()}
					</Button>
				{/if}
			{:else}
				<Empty.Root class="border p-4">
					<Empty.Header>
						<Empty.Description class="text-base">{m.plan_none()}</Empty.Description>
					</Empty.Header>
				</Empty.Root>
				<Button href="/members/{memberId}/plan" size="xl" class="mt-2">{m.plan_set_up()}</Button>
			{/if}
		</div>
	</Section>

	<AlertDialog.Root bind:open={confirmEnd}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>{m.plan_end_confirm()}</AlertDialog.Title>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel class="min-h-12">{m.cancel()}</AlertDialog.Cancel>
				<AlertDialog.Action
					variant="destructive"
					class="min-h-12"
					onclick={async () => {
						if (plan) await stopPlan({ membershipId: plan.id, memberId });
						confirmEnd = false;
					}}
				>
					{m.plan_end()}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
