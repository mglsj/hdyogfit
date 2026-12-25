<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import { toast } from 'svelte-sonner';
	import SaveBar from '#lib/components/app/SaveBar.svelte';
	import SelectMenu from '#lib/components/app/SelectMenu.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { addKey, getDatabaseReady } from '../keys.remote';

	const f = addKey.fields;
	const databaseReady = $derived(await getDatabaseReady());
	const made = $derived(addKey.result);

	let change = $state(false);
	let direct = $state(false);

	// They ask for the key, unseen, instead of holding it: it never stays in the terminal.
	const add = (address: string) =>
		`claude mcp add --transport http yogfit ${address} --header "Authorization: Bearer $key"`;
	const onWindows = (address: string) =>
		`$key = [Net.NetworkCredential]::new("", (Read-Host "Key" -AsSecureString)).Password; ${add(address)}; Remove-Variable key`;
	const elsewhere = (address: string) => `printf "Key: "; read -rs key; ${add(address)}; unset key`;
	const lengths = [
		{ value: '30', label: m.keys_days_30() },
		{ value: '90', label: m.keys_days_90() },
		{ value: '365', label: m.keys_days_365() },
		{ value: 'never', label: m.keys_never() }
	];

	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			toast.success(m.keys_copied());
		} catch {
			toast.error(m.keys_copy_failed());
		}
	}
</script>

{#snippet copyable(label: string, text: string)}
	<div class="flex flex-col gap-2">
		<p class="text-sm font-medium">{label}</p>
		<div class="flex items-center gap-2 rounded-lg border bg-card p-2 pl-3">
			<code class="min-w-0 flex-1 text-sm break-all select-all">{text}</code>
			<Button
				variant="outline"
				size="icon-lg"
				class="size-11"
				aria-label="{m.keys_copy()}: {label}"
				onclick={() => copy(text)}
			>
				<Copy aria-hidden="true" />
			</Button>
		</div>
	</div>
{/snippet}

{#if made}
	<!-- The form was longer: start reading from the top. -->
	<div class="flex flex-col gap-6" {@attach () => window.scrollTo({ top: 0 })}>
		<Alert.Root>
			<Alert.Title class="text-base">{m.keys_ready()}</Alert.Title>
			<Alert.Description class="text-base">{m.keys_once()}</Alert.Description>
		</Alert.Root>
		{@render copyable(m.keys_secret(), made.secret)}
		{@render copyable(m.keys_address(), made.address)}
		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">{m.keys_web_title()}</h2>
			<p class="text-muted-foreground">{m.keys_web_text()}</p>
		</section>
		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">{m.keys_code_title()}</h2>
			<p class="text-muted-foreground">{m.keys_code_text()}</p>
			{@render copyable(m.keys_code_windows(), onWindows(made.address))}
			{@render copyable(m.keys_code_other(), elsewhere(made.address))}
		</section>
		<Button href="/more/keys" size="xl" class="w-full">{m.keys_done()}</Button>
	</div>
{:else}
	<form {...addKey} class="flex flex-col gap-6" novalidate>
		<Field.Group>
			<Field.Field data-invalid={f.name.issues() ? true : undefined}>
				<Field.Label for="name">{m.keys_name()}</Field.Label>
				<Input
					autocomplete="off"
					enterkeyhint="done"
					id="name"
					aria-describedby={f.name.issues() ? 'name-error' : 'name-hint'}
					class="min-h-12 text-base"
					maxlength={32}
					{...f.name.as('text')}
				/>
				<Field.Description id="name-hint">{m.keys_name_hint()}</Field.Description>
				<Field.Error id="name-error" errors={f.name.issues()} />
			</Field.Field>

			<Field.Set>
				<Field.Label for="look" class="bg-card">
					<Field.Field orientation="horizontal" data-disabled="true">
						<Checkbox id="look" checked disabled class="size-5" />
						<Field.Content>
							<Field.Title class="text-base">{m.keys_look()}</Field.Title>
							<Field.Description>{m.keys_look_hint()}</Field.Description>
						</Field.Content>
					</Field.Field>
				</Field.Label>
				<Field.Label for="change" class="cursor-pointer bg-card">
					<Field.Field orientation="horizontal">
						<Checkbox
							id="change"
							name={f.change.as('checkbox').name}
							bind:checked={change}
							class="size-5"
						/>
						<Field.Content>
							<Field.Title class="text-base">{m.keys_change()}</Field.Title>
							<Field.Description>{m.keys_change_hint()}</Field.Description>
						</Field.Content>
					</Field.Field>
				</Field.Label>
				<Field.Label for="database" class="cursor-pointer bg-card">
					<Field.Field orientation="horizontal" data-disabled={!databaseReady}>
						<Checkbox
							id="database"
							name={f.database.as('checkbox').name}
							bind:checked={direct}
							disabled={!databaseReady}
							class="size-5"
						/>
						<Field.Content>
							<Field.Title class="text-base">{m.keys_database()}</Field.Title>
							<Field.Description>
								{databaseReady ? m.keys_database_hint() : m.keys_database_missing()}
							</Field.Description>
						</Field.Content>
					</Field.Field>
				</Field.Label>
			</Field.Set>

			<Field.Field>
				<Field.Label for="days">{m.keys_ends()}</Field.Label>
				<SelectMenu id="days" options={lengths} {...f.days.as('select', '90')} />
			</Field.Field>
		</Field.Group>

		<SaveBar
			pending={addKey.pending > 0}
			label={m.keys_add()}
			issues={f.allIssues()?.filter((i) => !i.path?.length)}
		/>
	</form>
{/if}
