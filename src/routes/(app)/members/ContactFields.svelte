<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PhoneDigits from '#lib/components/app/PhoneDigits.svelte';
	import { setField } from '#lib/components/app/labels.ts';
	import { onlyOneWithPhone } from '#lib/domain/members.ts';
	import { formatPhone } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { createMember } from './members.remote';

	/** One person to call: a kid's guardian, or an adult's emergency contact. */
	let {
		form,
		index,
		candidates,
		guardian,
		onremove
	}: {
		form: typeof createMember;
		index: number;
		candidates: { id: string; fullName: string; phone: string | null }[];
		/** A kid's guardian; otherwise an adult's emergency contact. */
		guardian: boolean;
		/** Left out when this one has to stay. */
		onremove?: () => void;
	} = $props();

	const f = $derived(form.fields.guardians[index]);
	const kind = $derived(f.kind.value() ?? 'member');
	const id = (name: string) => `guardian-${index}-${name}`;
	const title = $derived(guardian ? m.form_guardian() : m.member_emergency());
	const chosen = $derived(candidates.find((c) => c.id === f.memberId.value()));

	/** The member whose number is being typed, so nobody's details are kept twice. */
	const match = $derived(onlyOneWithPhone(candidates, f.phone.value() ?? ''));
	const useMember = (memberId: string) =>
		f.set({
			kind: 'member',
			memberId,
			name: '',
			phone: '',
			email: '',
			relation: f.relation.value() ?? ''
		});
</script>

<Field.Set class="rounded-xl border p-4">
	<Field.Legend>
		{#if !index}{title}{:else if guardian}{m.guardian_number({
				number: index + 1
			})}{:else}{m.contact_number({ number: index + 1 })}{/if}
	</Field.Legend>
	{#if guardian && !index}<Field.Description>{m.form_guardian_hint()}</Field.Description>{/if}
	<Field.Group>
		<ChoiceCards
			errors={f.kind.issues()}
			legend={title}
			options={[
				{ value: 'member', label: m.guardian_kind_member() },
				{ value: 'contact', label: m.guardian_kind_contact() }
			]}
			onselect={setField(f.kind)}
			radio={(value: string) => f.kind.as('radio', value as 'member')}
		/>
		{#if kind === 'member'}
			<Field.Field>
				<Field.Label for={id('member')}>
					{guardian ? m.guardian_member() : m.contact_member()}
				</Field.Label>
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
				{#if chosen}
					<Field.Description>
						{chosen.phone
							? m.contact_member_phone({ phone: formatPhone(chosen.phone) })
							: m.contact_member_no_phone()}
					</Field.Description>
				{/if}
			</Field.Field>
		{:else}
			<Field.Field>
				<Field.Label for={id('name')}>
					{guardian ? m.guardian_name() : m.form_emergency_name()}
				</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="next"
					id={id('name')}
					autocapitalize="words"
					{...f.name.as('text')}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label for={id('phone')}>
					{guardian ? m.guardian_phone() : m.form_emergency_phone()}
				</Field.Label>
				<PhoneDigits
					id={id('phone')}
					name={f.phone.as('tel').name}
					value={f.phone.value()}
					onchange={setField(f.phone)}
				/>
			</Field.Field>
			{#if match}
				<Alert.Root role="status">
					<Alert.Title>{m.contact_match({ name: match.fullName })}</Alert.Title>
					<Alert.Description class="flex flex-col gap-3 text-base">
						{guardian ? m.contact_match_hint_guardian() : m.contact_match_hint()}
						<Button class="min-h-12 self-start" onclick={() => useMember(match.id)}>
							{m.contact_match_use()}
						</Button>
					</Alert.Description>
				</Alert.Root>
			{/if}
			{#if guardian}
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
				{guardian ? m.guardian_remove() : m.contact_remove()}
			</Button>
		{/if}
	</Field.Group>
</Field.Set>
