/** Fields the page fills in by itself, which are nobody's unsaved work. */
const OWN = new Set(['opId', 'quotedPaise', 'revision', 'mode']);

/** What is in each field of a form, by name. */
export type Contents = Map<string, string>;

// SvelteKit adds the form's own id after the name, and the kind of value before it.
const plain = (name: string) => name.replace(/^[nb]:/, '').split('/')[0];

const valueOf = (data: FormData, name: string) =>
	JSON.stringify(data.getAll(name).map((v) => (typeof v === 'string' ? v : v.name)));

export function formContents(form: HTMLFormElement): Contents {
	const data = new FormData(form);
	return new Map(
		[...new Set(data.keys())]
			.filter((name) => !OWN.has(plain(name)))
			.map((name) => [name, valueOf(data, name)])
	);
}

/** Fields that appeared since: what they came with isn't something anyone typed. */
export function addNewFields(before: Contents, form: HTMLFormElement, added: Iterable<Node>) {
	const now = formContents(form);
	for (const node of added) {
		if (!(node instanceof Element)) continue;
		for (const field of [node, ...node.querySelectorAll('[name]')]) {
			const name = field.getAttribute('name');
			if (name && now.has(name) && !before.has(name)) before.set(name, now.get(name)!);
		}
	}
}

export function sameContents(a: Contents, b: Contents) {
	return a.size === b.size && [...a].every(([name, value]) => b.get(name) === value);
}
