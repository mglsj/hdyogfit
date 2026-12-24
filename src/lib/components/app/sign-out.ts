import { m } from '#lib/paraglide/messages.js';
import { loadQueue, phoneStore } from '#lib/attendance/queue.ts';
import { currentSync } from '../../../routes/(app)/attendance/sync.svelte';

/**
 * Runs before the sign-out form is sent. The sign-in page clears this device once signing out
 * has worked: without signal it doesn't, and this page must go on saving ticks.
 */
export function beforeSignOut(event: SubmitEvent, userId: string) {
	const sync = currentSync(userId);
	const unsent = sync?.queue.length ?? loadQueue(phoneStore, userId).length;
	if (!unsent) return;
	const message = sync?.storageFailed
		? m.attendance_signout_unstored()
		: m.attendance_signout_unsent({ count: unsent });
	if (!confirm(message)) event.preventDefault();
}
