<script lang="ts">
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import { statementModel } from '#lib/components/app/documents.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getMyStatement } from '../../portal.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const statement = $derived(await getMyStatement(params.party));
	const fileName = $derived(
		`${m.doc_statement()}-${statement.name}-${statement.today}.pdf`.replaceAll(/[\\/:\s]+/g, '-')
	);
</script>

<DocumentView doc={statementModel(statement, statement.today)} {fileName} />
