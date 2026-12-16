<script lang="ts">
	import { untrack } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import Upload from '@lucide/svelte/icons/upload';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import Section from '#lib/components/app/Section.svelte';
	import { studioToday } from '#lib/domain/calendar.ts';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		applyNext,
		getImport,
		retryFailures,
		saveImportBatches,
		uploadWorkbook
	} from './import.remote';
	import { failureText } from './labels';

	const overview = $derived(await getImport());

	let progress = $state<{ done: number; total: number } | null>(null);
	let failed = $state<string | null>(null);

	/** Brings records in a few at a time, so a slow phone connection never times out. */
	async function bringIn(runId: string, total: number) {
		failed = null;
		progress = { done: 0, total };
		try {
			for (;;) {
				const result = await applyNext(runId);
				progress = { done: progress.done + result.done, total };
				if (result.remaining === 0 || result.done === 0) break;
			}
		} catch (e) {
			failed = (e as { body?: { message?: string } }).body?.message ?? m.something_wrong();
		} finally {
			progress = null;
			await getImport().refresh();
		}
	}

	/** The batch choices as picked here; a refresh from the server never undoes a pick. */
	const chosen = $state({
		juniorBatchId: untrack(() => overview?.run.settings.juniorBatchId) ?? '',
		seniorBatchId: untrack(() => overview?.run.settings.seniorBatchId) ?? ''
	});
	// A new upload brings its own choices (carried over from the last one).
	let shownRun = untrack(() => overview?.run.id);
	$effect.pre(() => {
		if (!overview || overview.run.id === shownRun) return;
		shownRun = overview.run.id;
		chosen.juniorBatchId = overview.run.settings.juniorBatchId ?? '';
		chosen.seniorBatchId = overview.run.settings.seniorBatchId ?? '';
	});
	function saveBatches(runId: string) {
		void saveImportBatches({
			runId,
			juniorBatchId: chosen.juniorBatchId || null,
			seniorBatchId: chosen.seniorBatchId || null
		});
	}

	const counts = $derived(
		overview
			? [
					{ label: m.import_count_members(), value: String(overview.summary.newMembers) },
					{ label: m.import_count_known(), value: String(overview.summary.knownMembers) },
					{
						label: m.import_count_months(),
						value: m.import_done_of({
							done: overview.summary.monthsImported,
							total: overview.summary.months
						})
					},
					{
						label: m.import_count_receipts(),
						value: m.import_done_of({
							done: overview.summary.receiptsImported,
							total: overview.summary.receipts
						})
					},
					{
						label: m.import_count_expenses(),
						value: m.import_done_of({
							done: overview.summary.expensesImported,
							total: overview.summary.expenses
						})
					},
					{ label: m.import_count_leavers(), value: String(overview.summary.leavers) }
				]
			: []
	);
</script>

<PageHeader title={m.more_import()} back="/more" />

<p class="mb-6 text-muted-foreground">{m.import_intro()}</p>

{#snippet uploadForm(label: string)}
	<form {...uploadWorkbook} enctype="multipart/form-data" class="flex flex-col gap-3">
		<Field.Field data-invalid={uploadWorkbook.fields.file.issues() ? true : undefined}>
			<Field.Label for="file">{m.import_file()}</Field.Label>
			<Input
				id="file"
				class="h-12 text-base"
				accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
				{...uploadWorkbook.fields.file.as('file')}
			/>
			<Field.Error errors={uploadWorkbook.fields.file.issues()} />
		</Field.Field>
		<Button type="submit" size="xl" class="w-full" disabled={uploadWorkbook.pending > 0}>
			<Upload data-icon="inline-start" />{label}
		</Button>
	</form>
{/snippet}

{#if !overview}
	{@render uploadForm(m.import_upload())}
{:else}
	<Card.Root class="mb-6">
		<Card.Content class="flex items-center gap-3">
			<FileSpreadsheet class="size-6 shrink-0 text-muted-foreground" />
			<p class="font-medium break-all">
				{m.import_uploaded({
					name: overview.run.fileName,
					date: formatDate(studioToday(new Date(overview.run.createdAt)))
				})}
			</p>
		</Card.Content>
	</Card.Root>
	{#if overview.seenBefore}
		<Alert.Root class="mb-6">
			<Alert.Description>{m.import_seen_before()}</Alert.Description>
		</Alert.Root>
	{/if}

	<Section title={m.import_step_batches()}>
		<p class="text-sm text-muted-foreground">{m.import_batches_help()}</p>
		<div class="grid grid-cols-2 gap-3">
			{#each [{ key: 'juniorBatchId', label: m.import_juniors() }, { key: 'seniorBatchId', label: m.import_seniors() }] as const as select (select.key)}
				<Field.Field>
					<Field.Label for={select.key}>{select.label}</Field.Label>
					<NativeSelect.Root
						id={select.key}
						class="h-12 w-full"
						bind:value={chosen[select.key]}
						onchange={() => saveBatches(overview.run.id)}
					>
						<NativeSelect.Option value="" disabled>{m.import_choose()}</NativeSelect.Option>
						{#each overview.batches as b (b.id)}
							<NativeSelect.Option value={b.id}>{b.name}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				</Field.Field>
			{/each}
		</div>
	</Section>

	<Section title={m.import_step_questions()}>
		<Button href="/more/import/review" variant="outline" size="xl" class="w-full justify-between">
			{overview.open
				? m.import_questions_open({ count: overview.open })
				: m.import_questions_done()}
			<ChevronRight />
		</Button>
	</Section>

	<Section title={m.import_step_apply()}>
		<dl class="grid grid-cols-2 gap-2">
			{#each counts as c (c.label)}
				<div class="rounded-xl border bg-card p-3">
					<dt class="text-sm text-muted-foreground">{c.label}</dt>
					<dd class="text-lg font-semibold">{c.value}</dd>
				</div>
			{/each}
		</dl>
		{#if progress}
			<Progress value={progress.done} max={progress.total} aria-label={m.import_step_apply()} />
			<p class="text-center" aria-live="polite">
				{m.import_applying({ left: Math.max(progress.total - progress.done, 0) })}
			</p>
		{:else if overview.toApply > 0}
			{#if overview.open}<p class="text-sm text-muted-foreground">{m.import_left_out()}</p>{/if}
			<Button size="xl" class="w-full" onclick={() => bringIn(overview.run.id, overview.toApply)}>
				{m.import_apply({ count: overview.toApply })}
			</Button>
		{:else}
			<p class="font-medium">{m.import_all_in()}</p>
			{#if overview.open}<p class="text-sm text-muted-foreground">{m.import_left_out()}</p>{/if}
		{/if}
		{#if overview.gone.length}
			<Alert.Root>
				<Alert.Description>{m.import_gone({ count: overview.gone.length })}</Alert.Description>
			</Alert.Root>
		{/if}
		{#if failed}
			<Alert.Root variant="destructive"><Alert.Description>{failed}</Alert.Description></Alert.Root>
		{/if}
		{#if overview.failures.length}
			<Alert.Root variant="destructive">
				<Alert.Title>{m.import_failed({ count: overview.failures.length })}</Alert.Title>
				<Alert.Description>
					<ul class="list-disc pl-4">
						{#each overview.failures.slice(0, 10) as f (f.key)}
							<li class="break-all">
								{f.key.split(':').slice(1).join(' ').replace(/#\d+$/, '')}: {failureText(f.code)}
							</li>
						{/each}
					</ul>
				</Alert.Description>
			</Alert.Root>
			<Button variant="outline" size="lg" onclick={() => retryFailures(overview.run.id)}>
				{m.import_retry()}
			</Button>
		{/if}
	</Section>

	<Section title={m.import_step_check()}>
		<Button href="/more/import/check" variant="outline" size="xl" class="w-full justify-between">
			{m.import_check()}<ChevronRight />
		</Button>
	</Section>

	<Section title={m.import_upload_newer()}>
		{@render uploadForm(m.import_upload_newer())}
	</Section>
{/if}
