<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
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
			<Input id="displayName" autocapitalize="words" {...f.displayName.as('text')} />
			<Field.Error errors={f.displayName.issues()} />
		</Field.Field>
		<Field.Field data-invalid={f.email.issues() ? true : undefined}>
			<Field.Label for="email">{m.access_email()}</Field.Label>
			<Input id="email" autocomplete="off" {...f.email.as('email')} />
			<Field.Description>{m.access_email_hint()}</Field.Description>
			<Field.Error errors={f.email.issues()} />
		</Field.Field>
	</Field.Group>

	<ChoiceCards
		legend={m.access_role()}
		columns={1}
		options={[
			{ value: 'client', label: m.role_client() },
			{ value: 'instructor', label: m.role_instructor() },
			{ value: 'owner', label: m.role_owner() }
		]}
		radio={(value: string) => f.role.as('radio', value, value === 'client')}
	/>

	{#if isClient}
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-1 text-sm font-medium">{m.access_members()}</legend>
			<p class="mb-1 text-sm text-muted-foreground">{m.access_members_hint()}</p>
			{#each members as member (member.id)}
				<label
					class="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 bg-card px-3 has-checked:border-primary has-checked:bg-accent"
				>
					<input {...f.memberIds.as('checkbox', member.id)} class="size-5 accent-(--primary)" />
					<span>{member.fullName}</span>
					{#if member.familyName}<span class="text-sm text-muted-foreground">
							· {member.familyName}
						</span>{/if}
				</label>
			{/each}
		</fieldset>
	{/if}

	<SaveBar pending={invite.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
</form>
