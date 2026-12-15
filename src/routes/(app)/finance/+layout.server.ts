import { ownerOnly } from '../owner-only';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = (event) => ownerOnly(event);
