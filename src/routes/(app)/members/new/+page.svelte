<script lang="ts">
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import MemberForm from '../MemberForm.svelte';
	import { createMember, getMemberFormOptions } from '../members.remote';

	const options = await getMemberFormOptions();
	if (!createMember.fields.joiningDate.value()) {
		createMember.fields.set({
			fullName: '',
			phone: '',
			joiningDate: options.today,
			category: 'senior',
			defaultBatchId: '',
			familyKind: 'none',
			guardianKind: 'member'
		});
	}
</script>

<PageHeader title={m.member_new_title()} back="/members" />
<MemberForm form={createMember} {options} />
