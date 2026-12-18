<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getStudio, saveStudio } from '../../finance/money.remote';

	const studio = $derived(await getStudio());
	const s = $derived(saveStudio.fields);
</script>

<PageHeader title={m.studio_title()} back="/more" />

<div class="flex flex-col gap-4">
	<p class="text-muted-foreground">{m.studio_hint()}</p>
	<form aria-label={m.studio_title()} {...saveStudio} class="flex flex-col gap-4" novalidate>
		<Field.Group>
			{#each [['name', m.studio_name()], ['address', m.studio_address()], ['phone', m.studio_phone()], ['upiId', m.studio_upi()], ['upiName', m.studio_upi_name()]] as const as [key, label] (key)}
				<Field.Field data-invalid={s[key].issues() ? true : undefined}>
					<Field.Label for="studio-{key}">{label}</Field.Label>
					<Input
						autocomplete={key === 'phone'
							? 'tel'
							: key === 'name'
								? 'organization'
								: key === 'address'
									? 'street-address'
									: 'off'}
						inputmode={key === 'phone' ? 'tel' : key === 'upiId' ? 'email' : 'text'}
						{...key === 'phone' || key === 'upiId'
							? { spellcheck: false, autocapitalize: 'none' as const, autocorrect: 'off' as const }
							: {}}
						enterkeyhint={key === 'upiName' ? 'done' : 'next'}
						id="studio-{key}"
						aria-describedby={s[key].issues() ? `studio-${key}-error` : undefined}
						class="min-h-12 text-base"
						{...s[key].as(key === 'phone' ? 'tel' : 'text', studio[key])}
					/>
					<Field.Error id="studio-{key}-error" errors={s[key].issues()} />
				</Field.Field>
			{/each}
		</Field.Group>
		<SaveBar
			pending={saveStudio.pending > 0}
			issues={s.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
</div>
