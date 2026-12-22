import { m } from '#lib/paraglide/messages.js';
import { clearUserData, loadQueue } from '#lib/attendance/queue.ts';

/**
 * Runs before the sign-out form is sent. Unsent attendance would be lost: say so. Then forget
 * this person's data on this device.
 */
export function beforeSignOut(event: SubmitEvent, userId: string) {
	const unsent = loadQueue(localStorage, userId).length;
	if (unsent && !confirm(m.attendance_signout_unsent({ count: unsent }))) {
		event.preventDefault();
		return;
	}
	clearUserData(localStorage, userId);
	void globalThis.caches?.delete('pages');
}
