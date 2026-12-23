import type { Action } from '#lib/domain/permissions.ts';
import { requirePermission } from '../require-permission';
import type { LayoutServerLoad } from './$types';

/** Sections of /more and who may open them. The menu and Settings are open to everyone. */
const SECTIONS: [prefix: string, action: Action][] = [
	['/more/batches', 'schedule.manage'],
	['/more/calendar', 'schedule.manage'],
	['/more/notices', 'schedule.manage'],
	['/more/backup', 'backup.download'],
	['/more/access', 'access.manage'],
	['/more/packages', 'packages.manage'],
	['/more/studio', 'finance.view'],
	['/more/reminders', 'finance.view'],
	['/more/activity', 'activity.view'],
	['/more/keys', 'keys.manage']
];

export const load: LayoutServerLoad = (event) => {
	const section = SECTIONS.find(([prefix]) => event.url.pathname.startsWith(prefix));
	if (section) requirePermission(event, section[1]);
};
