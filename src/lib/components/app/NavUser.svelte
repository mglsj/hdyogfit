<script lang="ts">
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import LogOut from '@lucide/svelte/icons/log-out';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { beforeSignOut } from './sign-out.ts';

	/** Who is signed in, at the foot of the sidebar, with a menu to sign out. */
	let { userId, name, role }: { userId: string; name: string; role: string } = $props();

	let form = $state<HTMLFormElement>();
</script>

<form
	bind:this={form}
	method="POST"
	action="/logout"
	hidden
	onsubmit={(event) => beforeSignOut(event, userId)}
></form>

<Sidebar.Menu>
	<Sidebar.MenuItem>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Sidebar.MenuButton
						{...props}
						size="lg"
						class="group-data-[collapsible=icon]:size-12! group-data-[collapsible=icon]:justify-center data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
					>
						<Avatar.Root aria-hidden="true" class="size-8 rounded-lg after:rounded-lg">
							<Avatar.Fallback class="rounded-lg">{name.slice(0, 1).toUpperCase()}</Avatar.Fallback>
						</Avatar.Root>
						<span
							class="grid flex-1 text-start text-sm leading-tight group-data-[collapsible=icon]:sr-only"
						>
							<span class="truncate font-medium">{name}</span>
							<span class="truncate text-xs text-muted-foreground">{role}</span>
						</span>
						<EllipsisVertical
							aria-hidden="true"
							class="ms-auto group-data-[collapsible=icon]:hidden"
						/>
					</Sidebar.MenuButton>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content side="right" align="end" sideOffset={4} class="min-w-56 rounded-lg">
				<DropdownMenu.Item
					variant="destructive"
					class="min-h-10 text-base"
					onSelect={() => form?.requestSubmit()}
				>
					<LogOut aria-hidden="true" />
					{m.sign_out()}
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</Sidebar.MenuItem>
</Sidebar.Menu>
