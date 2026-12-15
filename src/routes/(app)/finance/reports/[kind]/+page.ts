import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

const KINDS = [
	'payments',
	'expenses',
	'daybook',
	'ledger',
	'capital',
	'dues',
	'attendance',
	'plans'
] as const;

export const load: PageLoad = ({ params }) => {
	const kind = KINDS.find((k) => k === params.kind);
	if (!kind) error(404);
	return { kind };
};
