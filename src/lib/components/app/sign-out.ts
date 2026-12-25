import { m } from '#lib/paraglide/messages.js';
import { clearDevice } from '#lib/attendance/device.ts';
import { loadQueue, phoneStore } from '#lib/attendance/queue.ts';
import { currentSync } from '../../../routes/(app)/attendance/sync.svelte';

/** Asks first when ticks on this phone were not sent yet. */
export function beforeSignOut(event: SubmitEvent, userId: string) {
	const sync = currentSync(userId);
	const unsent = sync?.queue.length ?? loadQueue(phoneStore, userId).length;
	if (!unsent) return;
	const message = sync?.storageFailed
		? m.attendance_signout_unstored()
		: m.attendance_signout_unsent({ count: unsent });
	if (!confirm(message)) event.preventDefault();
}

/**
 * Signs out from the form's submit. The device is cleared as soon as signing out has worked, not
 * by the sign-in page, which may never open if the signal drops. Without signal nothing is
 * cleared, and this page goes on saving ticks.
 */
export async function signOut(event: SubmitEvent, userId: string) {
	beforeSignOut(event, userId);
	if (event.defaultPrevented) return;
	event.preventDefault();
	const answer = await fetch('/logout', {
		method: 'POST',
		// Otherwise SvelteKit answers with JSON instead of the redirect.
		headers: { accept: 'text/html' },
		body: new URLSearchParams(),
		redirect: 'manual'
	}).catch(() => null);
	// Signed out is answered with a redirect, which is not followed here.
	if (answer?.type !== 'opaqueredirect') {
		alert(answer ? m.something_wrong() : m.no_internet());
		return;
	}
	clearDevice();
	location.assign('/login');
}
