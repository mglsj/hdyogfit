<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { categoryLabel, setField } from '#lib/components/app/labels.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getMemberPlans, startPlan } from '../../../billing.remote';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	/** Just added: the member is saved, and the plan can wait. */
	const isNew = $derived(page.url.searchParams.has('new'));
	const plans = $derived(await getMemberPlans(params.id));
	const form = $derived(startPlan.for(params.id));
	const f = $derived(form.fields);

	const name = (p: { nameEn: string; nameHi: string }) =>
		getLocale() === 'hi' ? p.nameHi : p.nameEn;
	const kind = $derived(f.kind.value() ?? 'per_class');
	const priceText = (p: NonNullable<typeof plans>['packages'][number]) =>
		p.current
			? formatRupees(kind === 'monthly' ? p.current.monthlyPaise : p.current.perClassPaise)
			: '';
</script>

<PageHeader title={m.plan_set_up()} back="/members/{params.id}" />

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

		<ChoiceCards
			errors={f.kind.issues()}
			legend={m.plan_kind()}
			options={[
				{ value: 'per_class', label: m.plan_per_class(), description: m.plan_per_class_hint() },
				{ value: 'monthly', label: m.plan_monthly(), description: m.plan_monthly_hint() }
			]}
			onselect={setField(f.kind)}
			radio={(value: 'per_class' | 'monthly') => f.kind.as('radio', value)}
		/>

		<Field.Group>
			<Field.Field data-invalid={f.packageId.issues() ? true : undefined}>
				<Field.Label for="packageId">{m.plan_package()}</Field.Label>
				<NativeSelect.Root
					autocomplete="off"
					id="packageId"
					aria-describedby={f.packageId.issues() ? 'packageId-error' : undefined}
					class="min-h-12 text-base"
					{...f.packageId.as('select', plans.self?.category ?? '')}
				>
					{#each plans.packages as p (p.id)}
						<NativeSelect.Option value={p.id}>{name(p)} · {priceText(p)}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
				<Field.Error id="packageId-error" errors={f.packageId.issues()} />
			</Field.Field>

			<Field.Field data-invalid={f.partnerId.issues() ? true : undefined}>
				<Field.Label for="partnerId">{m.plan_partner()}</Field.Label>
				<NativeSelect.Root
					autocomplete="off"
					id="partnerId"
					aria-describedby={f.partnerId.issues()
						? 'partnerId-hint partnerId-error'
						: 'partnerId-hint'}
					class="min-h-12 text-base"
					{...f.partnerId.as('select', '')}
				>
					<NativeSelect.Option value="">{m.plan_partner_none()}</NativeSelect.Option>
					{#each plans.partners as p (p.id)}
						<NativeSelect.Option value={p.id}>
							{p.fullName} ({categoryLabel[p.category]()})
						</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
				<Field.Description id="partnerId-hint">{m.plan_partner_hint()}</Field.Description>
				<Field.Error id="partnerId-error" errors={f.partnerId.issues()} />
			</Field.Field>

			<Field.Field data-invalid={f.startDate.issues() ? true : undefined}>
				<Field.Label for="startDate">{m.plan_start()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="startDate"
					aria-describedby={f.startDate.issues() ? 'startDate-error' : undefined}
					class="min-h-12 text-base"
					{...f.startDate.as('date', plans.today)}
				/>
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

		<SaveBar pending={form.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
	</form>
{/if}
