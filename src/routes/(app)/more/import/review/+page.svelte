<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import type { Issue, Choice } from '#lib/import/plan.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { decide, getImport } from '../import.remote';
	import { issueOptions, issueTitle } from '../labels';

	const overview = $derived(await getImport());
	const issues = $derived(overview?.issues ?? []);
	const open = $derived(issues.filter((i) => !i.decided && i.choices.length > 1));
	const answered = $derived(issues.filter((i) => i.decided && i.choices.length > 1));
	const fix = $derived(issues.filter((i) => i.choices.length <= 1));

	let view = $state('open');
	let saving = $state<string | null>(null);

	async function answer(key: string, choice: Choice | null, target: string | null = null) {
		saving = key;
		try {
			await decide({ key, choice, target });
		} finally {
			saving = null;
		}
	}

	const chosen = (issue: Issue) =>
		issueOptions(issue).find(
			(o) =>
				o.choice === issue.decided?.choice && (o.target ?? null) === (issue.decided?.target ?? null)
		)?.label;
</script>

<PageHeader title={m.import_review_title()} back="/more/import" />

{#snippet where(issue: Issue)}
	<Card.Description>
		{m.import_row({ sheet: issue.ref.sheet, row: issue.ref.row })}
	</Card.Description>
{/snippet}

{#snippet nothing()}
	<Empty.Root><Empty.Title>{m.import_none()}</Empty.Title></Empty.Root>
{/snippet}

<Tabs.Root bind:value={view}>
	<Tabs.List class="mb-6 grid h-12 w-full grid-cols-3">
		<Tabs.Trigger value="open">{m.import_tab_open()} ({open.length})</Tabs.Trigger>
		<Tabs.Trigger value="done">{m.import_tab_done()} ({answered.length})</Tabs.Trigger>
		<Tabs.Trigger value="fix">{m.import_tab_fix()} ({fix.length})</Tabs.Trigger>
	</Tabs.List>

	<Tabs.Content value="open" class="flex flex-col gap-3">
		{#each open as issue (issue.key)}
			<Card.Root>
				<Card.Header>
					<Card.Title class="text-base leading-snug">{issueTitle(issue)}</Card.Title>
					{@render where(issue)}
				</Card.Header>
				<Card.Content class="flex flex-col gap-2">
					{#each issueOptions(issue) as option (option.value)}
						<Button
							variant={option.choice === 'skip' ? 'ghost' : 'outline'}
							size="lg"
							class="h-auto min-h-12 w-full justify-start py-2 text-left whitespace-normal"
							disabled={saving === issue.key}
							onclick={() => answer(issue.key, option.choice, option.target)}
						>
							{option.label}
						</Button>
					{/each}
				</Card.Content>
			</Card.Root>
		{:else}
			{@render nothing()}
		{/each}
	</Tabs.Content>

	<Tabs.Content value="done" class="flex flex-col gap-3">
		{#each answered as issue (issue.key)}
			<Card.Root>
				<Card.Header>
					<Card.Title class="text-base leading-snug">{issueTitle(issue)}</Card.Title>
					{@render where(issue)}
				</Card.Header>
				<Card.Content class="flex items-center justify-between gap-3">
					<p class="flex items-center gap-2 font-medium">
						<Check class="size-5 shrink-0 text-primary" />{chosen(issue)}
					</p>
					<Button
						variant="ghost"
						disabled={saving === issue.key}
						onclick={() => answer(issue.key, null)}
					>
						{m.import_undo()}
					</Button>
				</Card.Content>
			</Card.Root>
		{:else}
			{@render nothing()}
		{/each}
	</Tabs.Content>

	<Tabs.Content value="fix" class="flex flex-col gap-3">
		<p class="text-sm text-muted-foreground">{m.import_fix_help()}</p>
		{#each fix as issue (issue.key)}
			<Card.Root>
				<Card.Header>
					<Card.Title class="text-base leading-snug">{issueTitle(issue)}</Card.Title>
					{@render where(issue)}
				</Card.Header>
			</Card.Root>
		{:else}
			{@render nothing()}
		{/each}
	</Tabs.Content>
</Tabs.Root>
