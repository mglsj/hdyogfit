import { requirePermission } from '../require-permission';
import type { LayoutServerLoad } from './$types';

/** Member records are for owners. Instructors only take attendance; families use /my. */
export const load: LayoutServerLoad = (event) => {
	requirePermission(event, 'member.register');
};
