import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Prices moved under More; old bookmarks still land there. */
export const load: PageServerLoad = ({ params }) =>
	redirect(308, `/more/packages/${encodeURIComponent(params.id)}`);
