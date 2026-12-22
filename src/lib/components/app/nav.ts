import House from '@lucide/svelte/icons/house';
import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
import Users from '@lucide/svelte/icons/users';
import IndianRupee from '@lucide/svelte/icons/indian-rupee';
import BriefcaseBusiness from '@lucide/svelte/icons/briefcase-business';
import Menu from '@lucide/svelte/icons/menu';
import { m } from '#lib/paraglide/messages.js';
import type { Role } from '#lib/domain/permissions.ts';

export type NavItem = { href: string; label: () => string; icon: typeof House };

const home: NavItem = { href: '/', label: m.nav_home, icon: House };
const attendance: NavItem = { href: '/attendance', label: m.nav_attendance, icon: ClipboardCheck };
const members: NavItem = { href: '/members', label: m.nav_members, icon: Users };
const finance: NavItem = { href: '/finance', label: m.nav_finance, icon: IndianRupee };
const fees: NavItem = { href: '/my/fees', label: m.nav_fees, icon: IndianRupee };
/** A teacher's own attendance and pay. */
const work = (userId: string): NavItem => ({
	href: `/work/${userId}`,
	label: m.teacher_own_title,
	icon: BriefcaseBusiness
});
const more: NavItem = { href: '/more', label: m.nav_more, icon: Menu };

/** What each role sees in the bottom bar / sidebar. Hidden is not secure: the server checks too. */
export function navFor(role: Role, userId: string): NavItem[] {
	switch (role) {
		case 'owner':
			return [home, attendance, members, finance, more];
		case 'instructor':
			// Only their own batches' people.
			return [home, attendance, members, work(userId), more];
		case 'client':
			return [home, fees, more];
	}
}

export function isActive(item: NavItem, pathname: string) {
	return item.href === '/'
		? pathname === '/'
		: pathname === item.href || pathname.startsWith(`${item.href}/`);
}
