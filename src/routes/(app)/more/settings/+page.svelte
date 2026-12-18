<script lang="ts">
	import { setField } from '#lib/components/app/labels.ts';
	import ChoiceCards from '#lib/components/app/ChoiceCards.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getSettings, saveSettings } from './settings.remote';

	const settings = $derived(await getSettings());
	const f = saveSettings.fields;
</script>

<PageHeader title={m.settings_title()} back="/more" />

<form
	{...saveSettings.enhance(async ({ submit }) => {
		if (await submit()) location.reload();
	})}
	class="flex flex-col gap-6"
>
	<ChoiceCards
		errors={f.locale.issues()}
		legend={m.settings_language()}
		options={[
			{ value: 'hi', label: 'हिंदी' },
			{ value: 'en', label: 'English' }
		]}
		onselect={setField(f.locale)}
		radio={(value: string) => f.locale.as('radio', value, settings.locale === value)}
	/>

	{#if settings.role === 'owner'}
		<ChoiceCards
			errors={f.defaultDashboard.issues()}
			legend={m.settings_dashboard()}
			options={[
				{ value: 'studio', label: m.dashboard_studio() },
				{ value: 'finance', label: m.dashboard_finance() }
			]}
			onselect={setField(f.defaultDashboard)}
			radio={(value: string) =>
				f.defaultDashboard.as('radio', value, settings.defaultDashboard === value)}
		/>
	{/if}

	<SaveBar pending={saveSettings.pending > 0} />
</form>
