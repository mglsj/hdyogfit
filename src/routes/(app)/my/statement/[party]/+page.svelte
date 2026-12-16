<script lang="ts">
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { statementModel } from '#lib/components/app/documents.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getMyStatement } from '../../portal.remote';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	const statement = $derived(await getMyStatement(params.party));
	const fileName = $derived(
		`${m.doc_statement()}-${statement.name}-${statement.today}.pdf`.replaceAll(/[\\/:\s]+/g, '-')
	);
</script>

<PageHeader title={m.portal_statement()} back="/my/fees" />

<DocumentView doc={statementModel(statement, statement.today)} {fileName} />
