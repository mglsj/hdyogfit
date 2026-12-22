<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PhoneDigits from '#lib/components/app/PhoneDigits.svelte';
	import { setField } from '#lib/components/app/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { createMember } from './members.remote';

	let {
		form,
		index,
		candidates,
		onremove
	}: {
		form: typeof createMember;
		index: number;
		candidates: { id: string; fullName: string }[];
		/** Left out when this is the only guardian. */
		onremove?: () => void;
	} = $props();

	const f = $derived(form.fields.guardians[index]);
	const kind = $derived(f.kind.value() ?? 'member');
	const id = (name: string) => `guardian-${index}-${name}`;
</script>

<Field.Set class="rounded-xl border p-4">
	<Field.Legend>
		{index ? m.guardian_number({ number: index + 1 }) : m.form_guardian()}
	</Field.Legend>
	<Field.Description>{index ? '' : m.form_guardian_hint()}</Field.Description>
	<Field.Group>
		<ChoiceCards
			errors={f.kind.issues()}
			legend={m.form_guardian()}
			options={[
				{ value: 'member', label: m.guardian_kind_member() },
				{ value: 'contact', label: m.guardian_kind_contact() }
			]}
			onselect={setField(f.kind)}
			radio={(value: string) => f.kind.as('radio', value as 'member')}
		/>
		{#if kind === 'member'}
			<Field.Field>
				<Field.Label for={id('member')}>{m.guardian_member()}</Field.Label>
				<NativeSelect
					autocomplete="off"
					id={id('member')}
					class="w-full"
					{...f.memberId.as('select')}
				>
					<NativeSelectOption value="">{m.choose()}</NativeSelectOption>
					{#each candidates as candidate (candidate.id)}
						<NativeSelectOption value={candidate.id}>{candidate.fullName}</NativeSelectOption>
					{/each}
				</NativeSelect>
			</Field.Field>
		{:else}
			<Field.Field>
				<Field.Label for={id('name')}>{m.guardian_name()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id={id('name')}
					autocapitalize="words"
					{...f.name.as('text')}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for={id('phone')}>{m.guardian_phone()}</Field.Label>
				<PhoneDigits
					id={id('phone')}
					name={f.phone.as('tel').name}
					value={f.phone.value()}
					onchange={setField(f.phone)}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for={id('email')}>
					{m.guardian_email()}
					<span class="font-normal text-muted-foreground">({m.optional()})</span>
				</Field.Label>
				<Input
					inputmode="email"
					spellcheck={false}
					autocapitalize="none"
					autocorrect="off"
					autocomplete="off"
					enterkeyhint="next"
					id={id('email')}
					aria-describedby={id('email-hint')}
					{...f.email.as('email')}
				/>
				<Field.Description id={id('email-hint')}>{m.guardian_email_hint()}</Field.Description>
			</Field.Field>
		{/if}
		<Field.Field>
			<Field.Label for={id('relation')}>{m.guardian_relation()}</Field.Label>
			<Input
				autocomplete="off"
				enterkeyhint="next"
				id={id('relation')}
				{...f.relation.as('text')}
			/>
		</Field.Field>
		{#if onremove}
			<Button variant="destructive" class="min-h-12 self-start" onclick={onremove}>
				{m.guardian_remove()}
			</Button>
		{/if}
	</Field.Group>
</Field.Set>
