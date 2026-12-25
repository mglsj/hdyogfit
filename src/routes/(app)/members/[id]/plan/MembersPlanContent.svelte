<script lang="ts">
	import { untrack } from 'svelte';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import SelectMenu from '#lib/components/app/SelectMenu.svelte';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { categoryLabel, setField } from '#lib/components/app/labels.ts';
	import { coverageOn } from '#lib/domain/billing.ts';
	import { formatRupees, rupeesToPaise } from '#lib/domain/pricing.ts';
	import { addDays, formatDate } from '#lib/format.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getMemberPlans, getPlanChange, getPlanPrices, startPlan } from '../../../billing.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	/** Just added: the member is saved, and the plan can wait. */
	const isNew = $derived(page.url.searchParams.has('new'));
	const plans = $derived(await getMemberPlans(params.id));
	const form = $derived(startPlan.for(params.id));
	const f = $derived(form.fields);

	/** Someone already on a plan gets it replaced, from a day the owner picks. */
	const old = $derived(plans?.current ?? null);
	const oldPartner = $derived(old?.members.find((x) => x.memberId !== params.id)?.memberId ?? '');
	/**
	 * The day an owner most likely means: the first visit nobody has charged, else the
	 * start of the month that is running.
	 */
	const suggestedStart = $derived.by(() => {
		if (!plans) return '';
		const [firstVisit] = plans.unplanned;
		if (!old) return firstVisit ?? plans.today;
		if (firstVisit && firstVisit < old.startDate) return firstVisit;
		const month =
			old.kind === 'monthly'
				? (coverageOn(old.periods, plans.today)?.from ?? plans.today)
				: `${plans.today.slice(0, 7)}-01`;
		return month > old.startDate ? month : old.startDate;
	});
	const rateText = (plan: typeof old) =>
		plan?.customRatePaise != null ? String(plan.customRatePaise / 100) : '';
	// Start from what they have now, so only the difference needs choosing.
	untrack(() => {
		if (old) f.kind.set(old.kind);
		f.packageId.set(old?.packageId ?? plans?.self?.category ?? '');
		f.partnerId.set(oldPartner);
		f.startDate.set(suggestedStart);
		f.customRate.set(rateText(old));
	});
	const start = $derived(f.startDate.value() ?? '');
	const prices = $derived(/^\d{4}-\d{2}-\d{2}$/.test(start) ? getPlanPrices(start) : null);
	const previewed = $derived(old && prices ? old.id : null);
	const partner = $derived(f.partnerId.value());
	const preview = $derived(
		previewed
			? getPlanChange({
					membershipId: previewed,
					from: start,
					memberIds: partner ? [params.id, partner] : [params.id],
					kind: f.kind.value() ?? 'per_class'
				})
			: null
	);
	// Not awaited: that would hold back the choice just made, and Save could still send the old
	// one. Until the fees for it are here, there is nothing to save.
	const change = $derived(preview?.ready ? preview.current : null);

	// A refused save may mean these fees changed: show them as they are now. (A refusal can't
	// carry them back.)
	let saving = false;
	$effect(() => {
		const now = form.pending > 0;
		if (saving && !now)
			untrack(() => {
				void preview?.refresh().catch(() => {});
			});
		saving = now;
	});

	function chooseKind(value: 'per_class' | 'monthly') {
		setField(f.kind)(value);
		// A rate agreed per class is not a rate per month.
		f.customRate.set(old?.kind === value ? rateText(old) : '');
	}

	const name = (p: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? p.nameHi : p.nameEn;
	const kind = $derived(f.kind.value() ?? 'per_class');
	const selected = $derived(f.packageId.value());
	const custom = $derived(f.customRate.value()?.trim() ?? '');
	function rate(id: string) {
		if (id === selected && custom) return rupeesToPaise(custom);
		const price = prices?.current?.find((p) => p.packageId === id);
		return kind === 'monthly' ? price?.monthlyPaise : price?.perClassPaise;
	}
	const quote = $derived(rate(selected ?? ''));
</script>

<PageHeader title={old ? m.plan_change() : m.plan_set_up()} back="/members/{params.id}" />

{#if isNew}
	<Alert.Root class="mb-6">
		<CircleCheck aria-hidden="true" />
		<Alert.Title class="text-base">{m.plan_new_saved()}</Alert.Title>
		<Alert.Description>
			<Button href="/members/{params.id}" variant="outline" size="lg" class="mt-2">
				{m.plan_skip()}
			</Button>
		</Alert.Description>
	</Alert.Root>
{/if}

{#if plans}
	<form {...form} class="flex flex-col gap-6" novalidate>
		<input {...f.memberId.as('hidden', params.id)} />
		<input {...f.replaces.as('hidden', old?.id ?? '')} />
		<input {...f.quotedPaise.as('hidden', String(quote ?? ''))} />
		{#if change}<input {...f.shownChange.as('hidden', JSON.stringify(change))} />{/if}

		<ChoiceCards
			errors={f.kind.issues()}
			legend={m.plan_kind()}
			options={[
				{ value: 'per_class', label: m.plan_per_class(), description: m.plan_per_class_hint() },
				{ value: 'monthly', label: m.plan_monthly(), description: m.plan_monthly_hint() }
			]}
			onselect={chooseKind}
			radio={(value: 'per_class' | 'monthly') => f.kind.as('radio', value)}
		/>

		<Field.Group>
			<Field.Field data-invalid={f.packageId.issues() ? true : undefined}>
				<Field.Label for="packageId">{m.plan_package()}</Field.Label>
				<SelectMenu
					id="packageId"
					aria-describedby={f.packageId.issues() ? 'packageId-error' : undefined}
					{...f.packageId.as('select')}
					options={plans.packages.map((p) => {
						const amount = rate(p.id);
						return {
							value: p.id,
							label: amount == null ? name(p) : `${name(p)} · ${formatRupees(amount)}`
						};
					})}
				/>
				{#if prices?.error}
					<Alert.Root variant="destructive">
						<Alert.Description>
							{m.plan_price_failed()}
							<Button
								type="button"
								variant="outline"
								onclick={() => prices?.refresh().catch(() => {})}
							>
								{m.retry()}
							</Button>
						</Alert.Description>
					</Alert.Root>
				{:else if prices?.ready && selected && !custom && quote == null}
					<Field.Description>{m.err_no_price()}</Field.Description>
				{/if}
				<Field.Error id="packageId-error" errors={f.packageId.issues()} />
			</Field.Field>

			<Field.Field data-invalid={f.partnerId.issues() ? true : undefined}>
				<Field.Label for="partnerId">{m.plan_partner()}</Field.Label>
				<SelectMenu
					id="partnerId"
					aria-describedby={f.partnerId.issues()
						? 'partnerId-hint partnerId-error'
						: 'partnerId-hint'}
					{...f.partnerId.as('select')}
					empty={m.plan_partner_none()}
					options={plans.partners.map((p) => ({
						value: p.id,
						label: `${p.fullName} (${categoryLabel[p.category]()})`
					}))}
				/>
				<Field.Description id="partnerId-hint">{m.plan_partner_hint()}</Field.Description>
				<Field.Error id="partnerId-error" errors={f.partnerId.issues()} />
			</Field.Field>

			<Field.Field data-invalid={f.startDate.issues() ? true : undefined}>
				<Field.Label for="startDate">{m.plan_start()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="startDate"
					aria-describedby={f.startDate.issues()
						? 'startDate-hint startDate-error'
						: 'startDate-hint'}
					class="min-h-12 text-base"
					{...f.startDate.as('date')}
				/>
				<Field.Description id="startDate-hint">{m.plan_start_hint()}</Field.Description>
				<Field.Error id="startDate-error" errors={f.startDate.issues()} />
			</Field.Field>

			<Field.Field data-invalid={f.customRate.issues() ? true : undefined}>
				<Field.Label for="customRate">{m.plan_custom_rate()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="customRate"
					aria-describedby={f.customRate.issues()
						? 'customRate-hint customRate-error'
						: 'customRate-hint'}
					class="min-h-12 text-base"
					inputmode="decimal"
					{...f.customRate.as('text')}
				/>
				<Field.Description id="customRate-hint">{m.plan_custom_rate_hint()}</Field.Description>
				<Field.Error id="customRate-error" errors={f.customRate.issues()} />
			</Field.Field>
		</Field.Group>

		{#if preview?.error}
			<Alert.Root variant="destructive">
				<Alert.Description class="flex flex-col items-start gap-2 text-base">
					{m.plan_change_unknown()}
					<Button
						variant="outline"
						size="lg"
						onclick={() => void preview?.refresh().catch(() => {})}
					>
						{m.retry()}
					</Button>
				</Alert.Description>
			</Alert.Root>
		{/if}
		{#if change}
			<Alert.Root role="status">
				<Alert.Title class="text-base">{m.plan_change_what()}</Alert.Title>
				<Alert.Description class="flex flex-col gap-1 text-base">
					{#each change.months as month (month.from)}
						<p>
							{m.plan_change_month({
								from: formatDate(month.from, { weekday: undefined }),
								to: formatDate(addDays(month.to, -1), { weekday: undefined }),
								amount: formatRupees(month.amountPaise)
							})}
						</p>
					{/each}
					{#if change.classCount}
						<p>
							{change.classCount === 1
								? m.plan_change_class_fee_one({ amount: formatRupees(change.classPaise) })
								: m.plan_change_class_fees({
										count: change.classCount,
										amount: formatRupees(change.classPaise)
									})}
						</p>
					{/if}
					{#if change.months.length || change.classCount}
						<p>{m.plan_change_paid()}</p>
					{:else}
						<p>{m.plan_change_nothing()}</p>
					{/if}
				</Alert.Description>
			</Alert.Root>
		{/if}

		<SaveBar
			disabled={(!!old && !change) || (!custom && quote == null)}
			pending={form.pending > 0}
			issues={f.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
{/if}
