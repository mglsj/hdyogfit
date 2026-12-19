<script lang="ts">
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

<MemberForm form={createMember} {options} />
