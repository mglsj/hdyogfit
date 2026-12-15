import { ownerOnly } from '../owner-only';
import type { LayoutServerLoad } from './$types';

// Settings is open to everyone; the rest of /more is owner-only.
export const load: LayoutServerLoad = (event) => {
	const path = event.url.pathname;
	if (path !== '/more' && !path.startsWith('/more/settings')) ownerOnly(event);
};
