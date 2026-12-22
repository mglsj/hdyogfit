<script lang="ts">
	import { studioToday } from '#lib/domain/calendar.ts';
	import LoadProblem from '#lib/components/app/LoadProblem.svelte';
	import MemberForm from '../MemberForm.svelte';
	import { createMember, getMemberFormOptions } from '../members.remote';

	const loaded = getMemberFormOptions();
	const options = $derived(
		loaded.current ?? {
			today: studioToday(),
			batches: [],
			families: [],
			guardianCandidates: [],
			canWriteNotes: false
		}
	);
	if (!createMember.fields.joiningDate.value()) {
		createMember.fields.set({
			fullName: '',
			phone: '',
			joiningDate: studioToday(),
			category: 'senior',
			defaultBatchId: '',
			familyKind: 'none',
			guardianKind: 'member'
		});
	}
</script>

<LoadProblem of={loaded} />
<MemberForm form={createMember} {options} />
