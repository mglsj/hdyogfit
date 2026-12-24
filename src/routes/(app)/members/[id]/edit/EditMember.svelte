<script lang="ts">
	import { untrack } from 'svelte';
	import MemberForm from '../../MemberForm.svelte';
	import {
		createMember,
		editMember,
		getMemberFormOptions,
		getMemberProfile
	} from '../../members.remote';

	let props: { id: string } = $props();
	// The page remounts this component when the id changes ({#key}), so read it once.
	const id = untrack(() => props.id);

	const [options, profile] = await Promise.all([getMemberFormOptions(), getMemberProfile(id)]);
	const member = profile.member;
	const form = editMember.for(member.id);

	form.fields.set({
		id: member.id,
		revision: member.revision ?? '',
		fullName: member.fullName,
		phone: member.phone ?? '',
		joiningDate: member.joiningDate,
		category: member.category,
		defaultBatchId: member.defaultBatchId ?? '',
		familyKind: member.familyId ? 'existing' : 'none',
		familyId: member.familyId ?? '',
		guardians: member.guardians.map((g) => ({
			kind: g.guardianMemberId ? ('member' as const) : ('contact' as const),
			memberId: g.guardianMemberId ?? '',
			name: g.name ?? '',
			phone: g.phone ?? '',
			email: g.email ?? '',
			relation: g.relation ?? ''
		})),
		dateOfBirth: member.dateOfBirth ?? '',
		email: member.email ?? '',
		gender: member.gender ?? '',
		address: member.address ?? '',
		privateNote: member.privateNote ?? ''
	});

	// A refused save may mean someone else changed the record: opening Edit again must start from
	// what is saved now, not from the copy the app remembers. (A refusal can't carry it back.)
	let saving = false;
	$effect(() => {
		const now = form.pending > 0;
		if (saving && !now) untrack(() => void getMemberProfile(id).refresh());
		saving = now;
	});
</script>

<MemberForm form={form as unknown as typeof createMember} {options} selfId={member.id} showReason>
	{#snippet extra()}
		<input {...form.fields.id.as('hidden', member.id)} />
		<input {...form.fields.revision.as('hidden', member.revision ?? '')} />
	{/snippet}
</MemberForm>
