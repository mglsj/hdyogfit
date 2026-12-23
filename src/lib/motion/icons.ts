/** Long enough for the slowest icon movement in motion.css. */
const PLAY_MS = 800;
const playing = new WeakMap<Element, ReturnType<typeof setTimeout>>();

/**
 * Plays a tapped control's icons once (motion.css). A tap rather than a touch, so scrolling a
 * list with a finger moves nothing. A mouse also gets them on hover, from CSS alone.
 */
export function playIcons(event: Event) {
	const control = (event.target as Element | null)?.closest?.(
		'a, button, summary, label, [role="button"]'
	);
	if (!control?.querySelector('.lucide-icon')) return;
	clearTimeout(playing.get(control));
	// Off for one layout read, so the same movement starts again on a second tap or under a mouse.
	control.setAttribute('data-play', 'off');
	void control.getBoundingClientRect();
	control.setAttribute('data-play', 'on');
	playing.set(
		control,
		setTimeout(() => control.removeAttribute('data-play'), PLAY_MS)
	);
}
