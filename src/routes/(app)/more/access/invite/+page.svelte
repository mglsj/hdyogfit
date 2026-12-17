<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { optionsOf, roleLabel } from '#lib/components/app/labels.ts';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getInviteOptions, invite } from '../access.remote';

	const members = $derived(await getInviteOptions());
	const f = invite.fields;
	const isClient = $derived((f.role.value() ?? 'client') === 'client');
</script>

<PageHeader title={m.access_invite_title()} back="/more/access" />

<form {...invite} class="flex flex-col gap-6" novalidate>
	<Field.Group>
		<Field.Field data-invalid={f.displayName.issues() ? true : undefined}>
			<Field.Label for="displayName">{m.access_name()}</Field.Label>
			<Input
				autocomplete="name"
				enterkeyhint="next"
				id="displayName"
				aria-describedby={f.displayName.issues() ? 'displayName-error' : undefined}
				autocapitalize="words"
				{...f.displayName.as('text')}
			/>
			<Field.Error id="displayName-error" errors={f.displayName.issues()} />
		</Field.Field>
		<Field.Field data-invalid={f.email.issues() ? true : undefined}>
			<Field.Label for="email">{m.access_email()}</Field.Label>
			<Input
				inputmode="email"
				spellcheck={false}
				autocapitalize="none"
				autocorrect="off"
				enterkeyhint="done"
				id="email"
				aria-describedby={f.email.issues() ? 'email-hint email-error' : 'email-hint'}
				autocomplete="email"
				{...f.email.as('email')}
			/>
			<Field.Description id="email-hint">{m.access_email_hint()}</Field.Description>
			<Field.Error id="email-error" errors={f.email.issues()} />
		</Field.Field>
	</Field.Group>

	<ChoiceCards
		errors={f.role.issues()}
		legend={m.access_role()}
		columns={1}
		options={optionsOf(roleLabel)}
		radio={(value: string) => f.role.as('radio', value, value === 'client')}
	/>

	{#if isClient}
		<fieldset aria-describedby="members-hint" class="flex flex-col gap-2">
			<legend class="mb-1 text-sm font-medium">{m.access_members()}</legend>
			<p id="members-hint" class="mb-1 text-sm text-muted-foreground">{m.access_members_hint()}</p>
			{#each members as member (member.id)}
				<label
					class="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 bg-card px-3 has-checked:border-primary has-checked:bg-accent"
				>
					<input
						aria-describedby={f.memberIds.issues() ? 'members-error' : undefined}
						{...f.memberIds.as('checkbox', member.id)}
						class="size-5 shrink-0 accent-(--primary)"
					/>
					<span>{member.fullName}</span>
					{#if member.familyName}<span class="text-sm text-muted-foreground">
							· {member.familyName}
						</span>{/if}
				</label>
			{/each}
			<Field.Error id="members-error" errors={f.memberIds.issues()} />
		</fieldset>
	{/if}

	<SaveBar pending={invite.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
</form>
