import { studioToday } from '#lib/domain/calendar.ts';

/** The phone's clock can run ahead of the server, which refuses a day that hasn't come yet. */
const GRACE = 60_000;
const startOf = (date: string) => Date.parse(`${date}T00:00:00+05:30`);

/** Today at the studio, also on a screen left open past midnight. Call while a component starts. */
export function liveToday() {
	let day = $state(studioToday());
	let moved = $state(false);
	/** How far the phone's clock is known to run ahead. */
	let ahead = 0;

	function moveTo(date: string) {
		if (date <= day) return;
		day = date;
		moved = true;
	}

	/** The server answered for another day than this one, and the server is right. */
	function follow(date: string) {
		if (date < day) {
			ahead = Math.max(ahead, Date.now() - startOf(day));
			day = date;
			moved = false;
		} else moveTo(date);
	}

	$effect(() => {
		const check = () => {
			const now = Date.now() - ahead - GRACE;
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- only read, never kept
			if (!document.hidden) moveTo(studioToday(new Date(now)));
		};
		const timer = setInterval(check, 30_000);
		document.addEventListener('visibilitychange', check);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', check);
		};
	});

	return {
		follow,
		get day() {
			return day;
		},
		/** Midnight passed while this screen was open. */
		get moved() {
			return moved;
		}
	};
}
