<script lang="ts">
	import DocumentView from '#lib/components/app/DocumentView.svelte';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { billModel } from '#lib/components/app/documents.ts';
	import { billLabel, pdfName } from '#lib/components/app/money.ts';
	import { getMyBill } from '../../portal.remote';
	import type { PageProps } from './$types';

	let { params }: Pick<PageProps, 'params'> = $props();
	const bill = $derived(await getMyBill(params.id));
</script>

<PageHeader title={billLabel(bill)} back="/my/fees" />

<DocumentView doc={billModel(bill)} fileName={pdfName(bill.number)} />
