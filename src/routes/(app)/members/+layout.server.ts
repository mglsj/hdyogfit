import { requirePermission } from '../require-permission';
import type { LayoutServerLoad } from './$types';

/** What teachers may open too, for their own batches. Everything else here is for owners. */
const TEACHER_PAGES = ['', '/[id]', '/[id]/attendance'].map((page) => `/(app)/members${page}`);

/** Families use /my instead. */
export const load: LayoutServerLoad = (event) => {
	const shared = TEACHER_PAGES.includes(event.route.id ?? '');
	requirePermission(event, shared ? 'member.browse' : 'member.register');
};
