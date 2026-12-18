import { requirePermission } from '../require-permission';
import type { LayoutServerLoad } from './$types';

/** Notifications are about fees and decisions: owners only. */
export const load: LayoutServerLoad = (event) => requirePermission(event, 'billing.manage');
