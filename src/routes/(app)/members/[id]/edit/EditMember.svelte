<script lang="ts">
	import { untrack } from 'svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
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
	const guardian = member.guardians[0];
	const form = editMember.for(member.id);

	form.fields.set({
		id: member.id,
		fullName: member.fullName,
		phone: member.phone.replace(/^\+91/, ''),
		joiningDate: member.joiningDate,
		category: member.category,
		defaultBatchId: member.defaultBatchId ?? '',
		familyKind: member.familyId ? 'existing' : 'none',
		familyId: member.familyId ?? '',
		guardianKind: guardian?.guardianMemberId ? 'member' : guardian ? 'contact' : 'member',
		guardianMemberId: guardian?.guardianMemberId ?? '',
		guardianName: guardian?.name ?? '',
		guardianPhone: guardian?.phone?.replace(/^\+91/, '') ?? '',
		guardianRelation: guardian?.relation ?? '',
		dateOfBirth: member.dateOfBirth ?? '',
		email: member.email ?? '',
		gender: member.gender ?? '',
		address: member.address ?? '',
		emergencyName: member.emergencyName ?? '',
		emergencyPhone: member.emergencyPhone?.replace(/^\+91/, '') ?? '',
		...(profile.canSeeNotes ? { privateNote: member.privateNote ?? '' } : {})
	});
</script>

<PageHeader title={m.member_edit_title()} back="/members/{member.id}" />
<MemberForm form={form as unknown as typeof createMember} {options} showReason>
	{#snippet extra()}
		<input {...form.fields.id.as('hidden', member.id)} />
	{/snippet}
</MemberForm>
