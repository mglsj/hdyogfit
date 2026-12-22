<script lang="ts">
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import RowSkeleton from '#lib/components/app/skeletons/RowSkeleton.svelte';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import { optionsOf, roleLabel, setField } from '#lib/components/app/labels.ts';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { page } from '$app/state';
	import { getInviteOptions, invite } from '../access.remote';

	const members = getInviteOptions();
	/** Only a superadmin can add owners. */
	const roles = $derived(
		optionsOf(roleLabel).filter((r) => r.value !== 'owner' || page.data.superadmin)
	);
	const f = invite.fields;
	const isClient = $derived((f.role.value() ?? 'client') === 'client');
</script>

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
		options={roles}
		onselect={setField(f.role)}
		radio={(value: string) => f.role.as('radio', value, value === 'client')}
	/>

	{#if isClient}
		<Field.Set aria-describedby="members-hint" class="flex flex-col gap-2">
			<Field.Legend class="mb-1 text-sm font-medium">{m.access_members()}</Field.Legend>
			<p id="members-hint" class="mb-1 text-sm text-muted-foreground">{m.access_members_hint()}</p>
			<LoadProblem of={members} />
			{#if !members.ready && !members.error}<RowSkeleton count={4} detail={false} />{/if}
			{#each members.current ?? [] as member (member.id)}
				<Field.Label
					for="invite-{member.id}"
					class="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl border-2 bg-card px-3 text-base has-data-checked:border-primary has-data-checked:bg-accent"
				>
					<Checkbox
						id="invite-{member.id}"
						checked={f.memberIds.value()?.includes(member.id) ?? false}
						name={f.memberIds.as('checkbox', member.id).name}
						value={member.id}
						aria-invalid={f.memberIds.issues() ? true : undefined}
						onCheckedChange={(checked) => {
							const ids = f.memberIds.value() ?? [];
							f.memberIds.set(checked ? [...ids, member.id] : ids.filter((id) => id !== member.id));
						}}
						aria-describedby={f.memberIds.issues() ? 'members-error' : undefined}
						class="size-5 shrink-0"
					/>
					<span>{member.fullName}</span>
					{#if member.familyName}<span class="text-sm text-muted-foreground">
							· {member.familyName}
						</span>{/if}
				</Field.Label>
			{/each}
			<Field.Error id="members-error" errors={f.memberIds.issues()} />
		</Field.Set>
	{/if}

	<SaveBar pending={invite.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
</form>
