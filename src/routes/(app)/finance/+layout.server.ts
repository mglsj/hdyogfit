import { requirePermission } from '../require-permission';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = (event) => requirePermission(event, 'finance.view');
