<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { m } from '#lib/paraglide/messages.js';
</script>

<main class="flex min-h-dvh items-center justify-center p-6">
	<Empty.Root>
		<Empty.Header>
			<h1 class="text-xl font-semibold">
				{page.status === 404
					? m.not_found()
					: page.status === 403
						? m.not_allowed()
						: m.something_wrong()}
			</h1>
		</Empty.Header>
		<Empty.Content>
			<Button href="/" size="xl">{m.go_home()}</Button>
		</Empty.Content>
	</Empty.Root>
</main>
