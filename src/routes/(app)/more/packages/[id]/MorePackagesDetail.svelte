<script lang="ts">
	import * as Item from '#lib/components/ui/item/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import ReasonField from '#lib/components/app/ReasonField.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { formatDate } from '#lib/format.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { changePrice, getPackage } from '../../../finance/finance.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const data = $derived(await getPackage(params.id));
	const pkg = $derived(data.pkg);
	const form = $derived(changePrice.for(params.id));
	const f = $derived(form.fields);
	const rupees = (paise: number | undefined) => (paise === undefined ? '' : String(paise / 100));
</script>

<PageHeader title={getLocale() === 'hi' ? pkg.nameHi : pkg.nameEn} back="/more/packages" />

<Section title={m.price_change()}>
	<form {...form} class="flex flex-col gap-6" novalidate>
		<input {...f.packageId.as('hidden', pkg.id)} />
		<Field.Group>
			<div class="paired-grid grid gap-4">
				<Field.Field data-invalid={f.perClass.issues() ? true : undefined}>
					<Field.Label for="perClass">{m.per_class()} (₹)</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="next"
						id="perClass"
						aria-describedby={f.perClass.issues() ? 'perClass-error' : undefined}
						inputmode="decimal"
						{...f.perClass.as('text', rupees(pkg.current?.perClassPaise))}
					/>
					<Field.Error id="perClass-error" errors={f.perClass.issues()} />
				</Field.Field>
				<Field.Field data-invalid={f.monthly.issues() ? true : undefined}>
					<Field.Label for="monthly">{m.per_month()} (₹)</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="next"
						id="monthly"
						aria-describedby={f.monthly.issues() ? 'monthly-error' : undefined}
						inputmode="decimal"
						{...f.monthly.as('text', rupees(pkg.current?.monthlyPaise))}
					/>
					<Field.Error id="monthly-error" errors={f.monthly.issues()} />
				</Field.Field>
			</div>
			<Field.Field data-invalid={f.effectiveFrom.issues() ? true : undefined}>
				<Field.Label for="effectiveFrom">{m.price_effective()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="effectiveFrom"
					aria-describedby={f.effectiveFrom.issues()
						? 'effectiveFrom-hint effectiveFrom-error'
						: 'effectiveFrom-hint'}
					min={data.today}
					{...f.effectiveFrom.as('date', data.today)}
				/>
				<Field.Description id="effectiveFrom-hint">{m.price_effective_hint()}</Field.Description>
				<Field.Error id="effectiveFrom-error" errors={f.effectiveFrom.issues()} />
			</Field.Field>
		</Field.Group>
		<ReasonField errors={f.reason.issues()} input={f.reason.as('text')} />
		<SaveBar pending={form.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
	</form>
</Section>

<Section title={m.price_history()}>
	<Item.Group class="gap-0 divide-y rounded-xl border bg-card">
		{#each [...pkg.history].reverse() as price (price.id)}
			<Item.Root role="listitem" class="flex items-center justify-between gap-2 p-4 text-base">
				<span class="text-muted-foreground">
					{m.price_since({ date: formatDate(price.effectiveFrom) })}
				</span>
				<span class="text-right">
					{formatRupees(price.perClassPaise)} · {formatRupees(price.monthlyPaise)}
				</span>
			</Item.Root>
		{/each}
	</Item.Group>
</Section>
