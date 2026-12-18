<script lang="ts">
	import { untrack } from 'svelte';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { waLink, waNumber } from '#lib/whatsapp.ts';

	let {
		build,
		phone,
		label = m.wa_button(),
		open = $bindable(false),
		trigger = true
	}: {
		build: (locale: 'en' | 'hi') => string;
		phone?: string | null;
		label?: string;
		open?: boolean;
		/** Show its own button; leave off to open it from elsewhere (a menu) with `open`. */
		trigger?: boolean;
	} = $props();

	let locale = $state(getLocale());
	let text = $state('');

	function preview(value: string) {
		if (value !== 'en' && value !== 'hi') return;
		locale = value;
		text = build(value);
	}

	// Fill in the message each time it opens, whether from its own button or from a menu.
	$effect(() => {
		if (open) untrack(() => preview(getLocale()));
	});
</script>

<Drawer.Root bind:open>
	{#if trigger}
		<Drawer.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="xl" class="w-full">
					<MessageCircle aria-hidden="true" data-icon="inline-start" />{label}
				</Button>
			{/snippet}
		</Drawer.Trigger>
	{/if}
	<Drawer.Content class="mx-auto max-w-lg overflow-y-auto">
		<Drawer.Header>
			<Drawer.Title>{label}</Drawer.Title>
			<Drawer.Description>{m.wa_preview()}</Drawer.Description>
		</Drawer.Header>
		<div class="flex flex-col gap-3 px-4">
			<ToggleGroup.Root
				type="single"
				variant="outline"
				class="w-full"
				aria-label={m.settings_language()}
				value={locale}
				onValueChange={preview}
			>
				<ToggleGroup.Item value="en" lang="en" class="min-h-12 flex-1 text-base">
					English
				</ToggleGroup.Item>
				<ToggleGroup.Item value="hi" lang="hi" class="min-h-12 flex-1 text-base">
					हिंदी
				</ToggleGroup.Item>
			</ToggleGroup.Root>
			<Textarea
				name="message"
				autocomplete="off"
				aria-label={m.wa_message()}
				lang={locale}
				bind:value={text}
				class="max-h-64 min-h-40 text-base"
			/>
			{#if !waNumber(phone ?? '')}
				<p class="text-muted-foreground">{m.wa_hint()}</p>
			{/if}
		</div>
		<Drawer.Footer>
			<Button
				size="xl"
				href={waLink(text, phone)}
				target="_blank"
				rel="noopener"
				disabled={!text.trim()}
			>
				<MessageCircle aria-hidden="true" data-icon="inline-start" />{m.wa_open()}
			</Button>
			<Drawer.Close class="min-h-12 text-base font-medium">{m.cancel()}</Drawer.Close>
		</Drawer.Footer>
	</Drawer.Content>
</Drawer.Root>
