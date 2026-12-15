<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
</script>

<!-- Shown in both languages, because the person hasn't chosen one yet. -->
<main
	class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-8 p-6 text-center"
>
	<img src="/logo.webp" alt="Heeradhan YogFit" width="160" height="160" class="size-40" />
	<h1 class="text-2xl font-semibold">
		अपनी भाषा चुनें<br />
		<span class="text-muted-foreground">Choose your language</span>
	</h1>
	<form method="POST" class="flex w-full flex-col gap-4">
		<Button type="submit" name="locale" value="hi" size="xl" class="h-16 w-full text-xl">
			हिंदी
		</Button>
		<Button
			type="submit"
			name="locale"
			value="en"
			size="xl"
			variant="outline"
			class="h-16 w-full text-xl"
		>
			English
		</Button>
	</form>
</main>
