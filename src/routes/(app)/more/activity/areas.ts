import { m } from '#lib/paraglide/messages.js';

/** The parts of the studio the activity log can be narrowed to. */
export const areas = {
	members: m.activity_members,
	money: m.activity_money,
	attendance: m.activity_attendance,
	schedule: m.activity_schedule,
	access: m.activity_access,
	settings: m.activity_settings
};
export type Area = keyof typeof areas;
