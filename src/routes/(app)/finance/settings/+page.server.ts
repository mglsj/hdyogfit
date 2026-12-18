import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Studio details moved under More; old bookmarks still land there. */
export const load: PageServerLoad = () => redirect(308, '/more/studio');
