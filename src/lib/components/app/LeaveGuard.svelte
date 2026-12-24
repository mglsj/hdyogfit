<script lang="ts">
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { leaving } from './leaving.ts';
	import { addNewFields, formContents, sameContents, type Contents } from './form-contents.ts';

	/**
	 * Goes inside a form: asks before someone leaves the page with changes they haven't saved.
	 * `pending` is true while the form is saving: nothing can be typed then, and only the save
	 * itself moves on without asking.
	 */
	let { pending }: { pending: boolean } = $props();

	let anchor: HTMLSpanElement;
	let open = $state(false);
	/** The form as it was when someone first touched it: it may fill itself in before that. */
	let before: Contents | null = null;
	let leave: (() => void) | null = null;

	$effect(() => {
		const form = anchor.closest('form');
		if (!form) return;
		leaving.agreed = false;
		const remember = () => (before ??= formContents(form));
		const watcher = new MutationObserver((changes) => {
			if (before)
				addNewFields(
					before,
					form,
					changes.flatMap((c) => [...c.addedNodes])
				);
		});
		watcher.observe(form, { childList: true, subtree: true });
		form.addEventListener('pointerdown', remember, true);
		form.addEventListener('focusin', remember, true);
		return () => {
			watcher.disconnect();
			form.removeEventListener('pointerdown', remember, true);
			form.removeEventListener('focusin', remember, true);
		};
	});

	$effect(() => {
		const form = anchor.closest('form');
		if (form) form.inert = pending;
	});

	beforeNavigate((navigation) => {
		const form = anchor?.closest('form');
		if (leaving.agreed || before === null || !form) return;
		const { from, to, type } = navigation;
		if (pending && type === 'goto') return;
		// The same page again keeps the form. (After the phone's back button the address bar
		// already shows the next page, so it can't be used here.)
		if (type !== 'leave' && to && from && samePage(to.url, from.url)) return;
		if (sameContents(before, formContents(form))) return;
		navigation.cancel();
		// Another form on this page is already asking.
		if (leaving.asked.has(navigation)) return;
		leaving.asked.add(navigation);
		// Closing the tab or reloading: the browser asks by itself.
		if (type === 'leave' || !to) return;
		const { url } = to;
		const steps = type === 'popstate' ? navigation.delta : undefined;
		const outside = navigation.willUnload;
		leave = () => {
			leaving.agreed = true;
			// Forms remember what was typed: forget it, as the question said.
			form.reset();
			if (steps) history.go(steps);
			else if (outside) location.href = url.href;
			else void goto(url);
		};
		open = true;
	});

	const samePage = (a: URL, b: URL) => a.pathname === b.pathname && a.search === b.search;

	// Saved, and still on the same page: start again from what is there now.
	afterNavigate(() => {
		if (pending) before = null;
	});
</script>

<span bind:this={anchor} hidden></span>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.leave_title()}</AlertDialog.Title>
			<AlertDialog.Description class="text-base">{m.leave_text()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-12">{m.leave_stay()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				class="min-h-12"
				onclick={() => {
					open = false;
					leave?.();
				}}
			>
				{m.leave_go()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
