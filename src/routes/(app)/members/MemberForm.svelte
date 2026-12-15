<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { categoryLabel, optionsOf } from '#lib/components/app/labels.ts';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import ReasonField from '#lib/components/app/ReasonField.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import type { createMember, getMemberFormOptions } from './members.remote';

	type MemberFormRemote = typeof createMember;
	type Options = Awaited<ReturnType<typeof getMemberFormOptions>>;

	let {
		form,
		options,
		extra,
		showReason = false
	}: {
		form: MemberFormRemote;
		options: Options;
		/** Extra fields such as the hidden id when editing. */ extra?: Snippet;
		/** Ask why the record changed (when editing). */
		showReason?: boolean;
	} = $props();

	const f = $derived(form.fields);
	const isJunior = $derived(f.category.value() === 'junior');
	const familyKind = $derived(f.familyKind.value() ?? 'none');
	const guardianKind = $derived(f.guardianKind.value() ?? 'member');
	const formIssues = $derived(form.fields.allIssues()?.filter((i) => !i.path?.length));
</script>

<form {...form} class="flex flex-col gap-6" novalidate>
	{@render extra?.()}

	<Field.Group>
		<Field.Field data-invalid={f.fullName.issues() ? true : undefined}>
			<Field.Label for="fullName">{m.form_name()}</Field.Label>
			<Input id="fullName" autocomplete="name" autocapitalize="words" {...f.fullName.as('text')} />
			<Field.Error errors={f.fullName.issues()} />
		</Field.Field>

		<Field.Field data-invalid={f.phone.issues() ? true : undefined}>
			<Field.Label for="phone">{m.form_phone()}</Field.Label>
			<Input id="phone" inputmode="tel" autocomplete="tel" {...f.phone.as('tel')} />
			<Field.Description>{m.form_phone_hint()}</Field.Description>
			<Field.Error errors={f.phone.issues()} />
		</Field.Field>

		<Field.Field>
			<ChoiceCards
				legend={m.form_category()}
				options={optionsOf(categoryLabel)}
				radio={(value: string) => f.category.as('radio', value)}
			/>
			<Field.Description>{m.form_category_hint()}</Field.Description>
		</Field.Field>

		<Field.Field data-invalid={f.defaultBatchId.issues() ? true : undefined}>
			<Field.Label for="defaultBatchId">{m.form_batch()}</Field.Label>
			<NativeSelect id="defaultBatchId" class="w-full" {...f.defaultBatchId.as('select')}>
				<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
				{#each options.batches as batch (batch.id)}
					<NativeSelectOption value={batch.id}>{batch.name}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<Field.Error errors={f.defaultBatchId.issues()} />
		</Field.Field>

		<Field.Field data-invalid={f.joiningDate.issues() ? true : undefined}>
			<Field.Label for="joiningDate">{m.form_joining()}</Field.Label>
			<Input id="joiningDate" {...f.joiningDate.as('date')} />
			<Field.Error errors={f.joiningDate.issues()} />
		</Field.Field>
	</Field.Group>

	{#if isJunior}
		<Field.Set class="rounded-xl border p-4">
			<Field.Legend>{m.form_guardian()}</Field.Legend>
			<Field.Description>{m.form_guardian_hint()}</Field.Description>
			<Field.Group>
				<ChoiceCards
					legend={m.form_guardian()}
					options={[
						{ value: 'member', label: m.guardian_kind_member() },
						{ value: 'contact', label: m.guardian_kind_contact() }
					]}
					radio={(value: string) => f.guardianKind.as('radio', value)}
				/>
				{#if guardianKind === 'member'}
					<Field.Field>
						<Field.Label for="guardianMemberId">{m.guardian_member()}</Field.Label>
						<NativeSelect id="guardianMemberId" class="w-full" {...f.guardianMemberId.as('select')}>
							<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
							{#each options.guardianCandidates as candidate (candidate.id)}
								<NativeSelectOption value={candidate.id}>{candidate.fullName}</NativeSelectOption>
							{/each}
						</NativeSelect>
					</Field.Field>
				{:else}
					<Field.Field>
						<Field.Label for="guardianName">{m.guardian_name()}</Field.Label>
						<Input id="guardianName" autocapitalize="words" {...f.guardianName.as('text')} />
					</Field.Field>
					<Field.Field>
						<Field.Label for="guardianPhone">{m.guardian_phone()}</Field.Label>
						<Input id="guardianPhone" inputmode="tel" {...f.guardianPhone.as('tel')} />
					</Field.Field>
				{/if}
				<Field.Field>
					<Field.Label for="guardianRelation">{m.guardian_relation()}</Field.Label>
					<Input id="guardianRelation" {...f.guardianRelation.as('text')} />
				</Field.Field>
			</Field.Group>
		</Field.Set>
	{/if}

	<Field.Group>
		<ChoiceCards
			legend={m.form_family()}
			columns={options.families.length ? 3 : 2}
			options={[
				{ value: 'none', label: m.family_none() },
				{ value: 'new', label: m.family_new() },
				...(options.families.length
					? [{ value: 'existing' as const, label: m.family_existing() }]
					: [])
			]}
			radio={(value: string) => f.familyKind.as('radio', value)}
		/>
		{#if familyKind === 'new'}
			<Field.Field data-invalid={f.familyName.issues() ? true : undefined}>
				<Field.Label for="familyName">{m.family_new_name()}</Field.Label>
				<Input id="familyName" autocapitalize="words" {...f.familyName.as('text')} />
				<Field.Error errors={f.familyName.issues()} />
			</Field.Field>
		{:else if familyKind === 'existing'}
			<Field.Field>
				<Field.Label for="familyId">{m.family_choose()}</Field.Label>
				<NativeSelect id="familyId" class="w-full" {...f.familyId.as('select')}>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					{#each options.families as family (family.id)}
						<NativeSelectOption value={family.id}>{family.name}</NativeSelectOption>
					{/each}
				</NativeSelect>
			</Field.Field>
		{/if}
	</Field.Group>

	<details class="group rounded-xl border">
		<summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-medium">
			{m.form_more()}
			<span class="text-sm font-normal text-muted-foreground">({m.optional()})</span>
			<ChevronDown class="ml-auto size-5 transition-transform group-open:rotate-180" />
		</summary>
		<Field.Group class="p-4 pt-2">
			<Field.Field>
				<Field.Label for="dateOfBirth">{m.form_dob()}</Field.Label>
				<Input id="dateOfBirth" {...f.dateOfBirth.as('date')} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="email">{m.form_email()}</Field.Label>
				<Input id="email" autocomplete="email" {...f.email.as('email')} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="gender">{m.form_gender()}</Field.Label>
				<NativeSelect id="gender" class="w-full" {...f.gender.as('select')}>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					<NativeSelectOption value="female">{m.gender_female()}</NativeSelectOption>
					<NativeSelectOption value="male">{m.gender_male()}</NativeSelectOption>
					<NativeSelectOption value="other">{m.gender_other()}</NativeSelectOption>
				</NativeSelect>
			</Field.Field>
			<Field.Field>
				<Field.Label for="address">{m.form_address()}</Field.Label>
				<Textarea id="address" rows={2} {...f.address.as('text')} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="emergencyName">{m.form_emergency_name()}</Field.Label>
				<Input id="emergencyName" {...f.emergencyName.as('text')} />
			</Field.Field>
			<Field.Field data-invalid={f.emergencyPhone.issues() ? true : undefined}>
				<Field.Label for="emergencyPhone">{m.form_emergency_phone()}</Field.Label>
				<Input id="emergencyPhone" inputmode="tel" {...f.emergencyPhone.as('tel')} />
				<Field.Error errors={f.emergencyPhone.issues()} />
			</Field.Field>
			{#if options.canWriteNotes}
				<Field.Field>
					<Field.Label for="privateNote">{m.form_private_note()}</Field.Label>
					<Textarea id="privateNote" rows={3} {...f.privateNote.as('text')} />
					<Field.Description>{m.form_private_note_hint()}</Field.Description>
				</Field.Field>
			{/if}
		</Field.Group>
	</details>

	{#if showReason}
		<ReasonField input={f.reason.as('text')} />
	{/if}

	<SaveBar pending={form.pending > 0} issues={formIssues} />
</form>
