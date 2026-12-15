<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { addNotice, getNotices } from '../notices.remote';

	const { today } = $derived(await getNotices());
	const f = addNotice.fields;
</script>

<PageHeader title={m.notices_add()} back="/more/notices" />

<form {...addNotice} class="flex flex-col gap-6" novalidate>
	<Field.Group>
		<Field.Field data-invalid={f.title.issues() ? true : undefined}>
			<Field.Label for="title">{m.notices_heading()}</Field.Label>
			<Input id="title" class="h-12 text-base" maxlength={120} {...f.title.as('text')} />
			<Field.Error errors={f.title.issues()} />
		</Field.Field>

		<Field.Field>
			<Field.Label for="body">{m.notices_body()}</Field.Label>
			<Textarea id="body" rows={4} class="text-base" maxlength={1000} {...f.body.as('text')} />
		</Field.Field>

		<div class="grid grid-cols-2 gap-4">
			<Field.Field data-invalid={f.startsOn.issues() ? true : undefined}>
				<Field.Label for="startsOn">{m.notices_from()}</Field.Label>
				<Input id="startsOn" {...f.startsOn.as('date', today)} />
				<Field.Error errors={f.startsOn.issues()} />
			</Field.Field>
			<Field.Field data-invalid={f.endsOn.issues() ? true : undefined}>
				<Field.Label for="endsOn">{m.notices_until()}</Field.Label>
				<Input id="endsOn" min={today} {...f.endsOn.as('date')} />
				<Field.Error errors={f.endsOn.issues()} />
			</Field.Field>
		</div>
	</Field.Group>

	<SaveBar pending={addNotice.pending > 0} issues={f.allIssues()?.filter((i) => !i.path?.length)} />
</form>
