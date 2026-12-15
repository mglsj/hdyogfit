<script lang="ts">
	import qrcode from 'qrcode-generator';

	/** A scannable UPI payment code, drawn as crisp SVG squares. */
	let { payload, label }: { payload: string; label: string } = $props();

	const path = $derived.by(() => {
		const code = qrcode(0, 'M');
		code.addData(payload);
		code.make();
		const count = code.getModuleCount();
		let d = '';
		for (let r = 0; r < count; r++) {
			for (let c = 0; c < count; c++) if (code.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
		}
		return { d, size: count + 8 };
	});
</script>

<svg
	viewBox="0 0 {path.size} {path.size}"
	role="img"
	aria-label={label}
	class="aspect-square w-full max-w-64 rounded-xl bg-white"
	shape-rendering="crispEdges"
>
	<path d={path.d} fill="#000" />
</svg>
