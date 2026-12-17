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
			<Input
				enterkeyhint="next"
				id="fullName"
				aria-describedby={f.fullName.issues() ? 'fullName-error' : undefined}
				autocomplete="name"
				autocapitalize="words"
				{...f.fullName.as('text')}
			/>
			<Field.Error id="fullName-error" errors={f.fullName.issues()} />
		</Field.Field>

		<Field.Field data-invalid={f.phone.issues() ? true : undefined}>
			<Field.Label for="phone">{m.form_phone()}</Field.Label>
			<Input
				spellcheck={false}
				autocapitalize="none"
				autocorrect="off"
				enterkeyhint="next"
				id="phone"
				aria-describedby={f.phone.issues() ? 'phone-hint phone-error' : 'phone-hint'}
				inputmode="tel"
				autocomplete="tel"
				{...f.phone.as('tel')}
			/>
			<Field.Description id="phone-hint">{m.form_phone_hint()}</Field.Description>
			<Field.Error id="phone-error" errors={f.phone.issues()} />
		</Field.Field>

		<Field.Field>
			<ChoiceCards
				errors={f.category.issues()}
				hint={m.form_category_hint()}
				legend={m.form_category()}
				options={optionsOf(categoryLabel)}
				radio={(value: string) => f.category.as('radio', value)}
			/>
		</Field.Field>

		<Field.Field data-invalid={f.defaultBatchId.issues() ? true : undefined}>
			<Field.Label for="defaultBatchId">{m.form_batch()}</Field.Label>
			<NativeSelect
				autocomplete="off"
				id="defaultBatchId"
				aria-describedby={f.defaultBatchId.issues() ? 'defaultBatchId-error' : undefined}
				class="w-full"
				{...f.defaultBatchId.as('select')}
			>
				<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
				{#each options.batches as batch (batch.id)}
					<NativeSelectOption value={batch.id}>{batch.name}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<Field.Error id="defaultBatchId-error" errors={f.defaultBatchId.issues()} />
		</Field.Field>

		<Field.Field data-invalid={f.joiningDate.issues() ? true : undefined}>
			<Field.Label for="joiningDate">{m.form_joining()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="done"
				id="joiningDate"
				aria-describedby={f.joiningDate.issues() ? 'joiningDate-error' : undefined}
				{...f.joiningDate.as('date')}
			/>
			<Field.Error id="joiningDate-error" errors={f.joiningDate.issues()} />
		</Field.Field>
	</Field.Group>

	{#if isJunior}
		<Field.Set class="rounded-xl border p-4">
			<Field.Legend>{m.form_guardian()}</Field.Legend>
			<Field.Description>{m.form_guardian_hint()}</Field.Description>
			<Field.Group>
				<ChoiceCards
					errors={f.guardianKind.issues()}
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
						<NativeSelect
							autocomplete="off"
							id="guardianMemberId"
							aria-describedby={f.guardianMemberId.issues() ? 'guardianMemberId-error' : undefined}
							class="w-full"
							{...f.guardianMemberId.as('select')}
						>
							<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
							{#each options.guardianCandidates as candidate (candidate.id)}
								<NativeSelectOption value={candidate.id}>{candidate.fullName}</NativeSelectOption>
							{/each}
						</NativeSelect>
						<Field.Error id="guardianMemberId-error" errors={f.guardianMemberId.issues()} />
					</Field.Field>
				{:else}
					<Field.Field>
						<Field.Label for="guardianName">{m.guardian_name()}</Field.Label>
						<Input
							autocomplete="section-guardian name"
							enterkeyhint="next"
							id="guardianName"
							aria-describedby={f.guardianName.issues() ? 'guardianName-error' : undefined}
							autocapitalize="words"
							{...f.guardianName.as('text')}
						/>
						<Field.Error id="guardianName-error" errors={f.guardianName.issues()} />
					</Field.Field>
					<Field.Field>
						<Field.Label for="guardianPhone">{m.guardian_phone()}</Field.Label>
						<Input
							autocomplete="section-guardian tel"
							spellcheck={false}
							autocapitalize="none"
							autocorrect="off"
							enterkeyhint="next"
							id="guardianPhone"
							aria-describedby={f.guardianPhone.issues() ? 'guardianPhone-error' : undefined}
							inputmode="tel"
							{...f.guardianPhone.as('tel')}
						/>
						<Field.Error id="guardianPhone-error" errors={f.guardianPhone.issues()} />
					</Field.Field>
				{/if}
				<Field.Field>
					<Field.Label for="guardianRelation">{m.guardian_relation()}</Field.Label>
					<Input
						autocomplete="off"
						enterkeyhint="next"
						id="guardianRelation"
						aria-describedby={f.guardianRelation.issues() ? 'guardianRelation-error' : undefined}
						{...f.guardianRelation.as('text')}
					/>
					<Field.Error id="guardianRelation-error" errors={f.guardianRelation.issues()} />
				</Field.Field>
			</Field.Group>
		</Field.Set>
	{/if}

	<Field.Group>
		<ChoiceCards
			errors={f.familyKind.issues()}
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
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="familyName"
					aria-describedby={f.familyName.issues() ? 'familyName-error' : undefined}
					autocapitalize="words"
					{...f.familyName.as('text')}
				/>
				<Field.Error id="familyName-error" errors={f.familyName.issues()} />
			</Field.Field>
		{:else if familyKind === 'existing'}
			<Field.Field>
				<Field.Label for="familyId">{m.family_choose()}</Field.Label>
				<NativeSelect
					autocomplete="off"
					id="familyId"
					aria-describedby={f.familyId.issues() ? 'familyId-error' : undefined}
					class="w-full"
					{...f.familyId.as('select')}
				>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					{#each options.families as family (family.id)}
						<NativeSelectOption value={family.id}>{family.name}</NativeSelectOption>
					{/each}
				</NativeSelect>
				<Field.Error id="familyId-error" errors={f.familyId.issues()} />
			</Field.Field>
		{/if}
	</Field.Group>

	<details class="group rounded-xl border">
		<summary
			class="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-2 px-4 font-medium"
		>
			{m.form_more()}
			<span class="text-sm font-normal text-muted-foreground">({m.optional()})</span>
			<ChevronDown
				aria-hidden="true"
				class="ml-auto size-5 transition-transform group-open:rotate-180"
			/>
		</summary>
		<Field.Group class="p-4 pt-2">
			<Field.Field>
				<Field.Label for="dateOfBirth">{m.form_dob()}</Field.Label>
				<Input
					autocomplete="bday"
					enterkeyhint="next"
					id="dateOfBirth"
					aria-describedby={f.dateOfBirth.issues() ? 'dateOfBirth-error' : undefined}
					{...f.dateOfBirth.as('date')}
				/>
				<Field.Error id="dateOfBirth-error" errors={f.dateOfBirth.issues()} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="email">{m.form_email()}</Field.Label>
				<Input
					inputmode="email"
					spellcheck={false}
					autocapitalize="none"
					autocorrect="off"
					enterkeyhint="next"
					id="email"
					aria-describedby={f.email.issues() ? 'email-error' : undefined}
					autocomplete="email"
					{...f.email.as('email')}
				/>
				<Field.Error id="email-error" errors={f.email.issues()} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="gender">{m.form_gender()}</Field.Label>
				<NativeSelect
					autocomplete="sex"
					id="gender"
					aria-describedby={f.gender.issues() ? 'gender-error' : undefined}
					class="w-full"
					{...f.gender.as('select')}
				>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					<NativeSelectOption value="female">{m.gender_female()}</NativeSelectOption>
					<NativeSelectOption value="male">{m.gender_male()}</NativeSelectOption>
					<NativeSelectOption value="other">{m.gender_other()}</NativeSelectOption>
				</NativeSelect>
				<Field.Error id="gender-error" errors={f.gender.issues()} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="address">{m.form_address()}</Field.Label>
				<Textarea
					autocomplete="street-address"
					id="address"
					aria-describedby={f.address.issues() ? 'address-error' : undefined}
					rows={2}
					{...f.address.as('text')}
				/>
				<Field.Error id="address-error" errors={f.address.issues()} />
			</Field.Field>
			<Field.Field>
				<Field.Label for="emergencyName">{m.form_emergency_name()}</Field.Label>
				<Input
					autocomplete="section-emergency name"
					enterkeyhint="next"
					id="emergencyName"
					aria-describedby={f.emergencyName.issues() ? 'emergencyName-error' : undefined}
					{...f.emergencyName.as('text')}
				/>
				<Field.Error id="emergencyName-error" errors={f.emergencyName.issues()} />
			</Field.Field>
			<Field.Field data-invalid={f.emergencyPhone.issues() ? true : undefined}>
				<Field.Label for="emergencyPhone">{m.form_emergency_phone()}</Field.Label>
				<Input
					autocomplete="section-emergency tel"
					spellcheck={false}
					autocapitalize="none"
					autocorrect="off"
					enterkeyhint="done"
					id="emergencyPhone"
					aria-describedby={f.emergencyPhone.issues() ? 'emergencyPhone-error' : undefined}
					inputmode="tel"
					{...f.emergencyPhone.as('tel')}
				/>
				<Field.Error id="emergencyPhone-error" errors={f.emergencyPhone.issues()} />
			</Field.Field>
			{#if options.canWriteNotes}
				<Field.Field>
					<Field.Label for="privateNote">{m.form_private_note()}</Field.Label>
					<Textarea
						autocomplete="off"
						id="privateNote"
						aria-describedby={f.privateNote.issues()
							? 'privateNote-hint privateNote-error'
							: 'privateNote-hint'}
						rows={3}
						{...f.privateNote.as('text')}
					/>
					<Field.Description id="privateNote-hint">{m.form_private_note_hint()}</Field.Description>
					<Field.Error id="privateNote-error" errors={f.privateNote.issues()} />
				</Field.Field>
			{/if}
		</Field.Group>
	</details>

	{#if showReason}
		<ReasonField errors={f.reason.issues()} input={f.reason.as('text')} />
	{/if}

	<SaveBar pending={form.pending > 0} issues={formIssues} />
</form>
