/** Mistakes in our own code: their messages name code, never what someone typed. */
const CODE_MISTAKES = new Set(['TypeError', 'ReferenceError', 'RangeError']);

type Described = {
	name: string;
	message?: string;
	/** Postgres's error code, and the table and rule it is about. */
	code?: string;
	table?: string;
	constraint?: string;
	/** Where in the code it happened. */
	at?: string[];
	cause?: Described;
};

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/**
 * The stack without the message it starts with, whose lines can look like frames ("at the clinic
 * 10:30:00"). When the message isn't found where it should be, nothing is kept.
 */
function framesOf({ message, stack = '' }: Error) {
	if (!message) return stack;
	const start = stack.indexOf(message);
	return start < 0 ? '' : stack.slice(start + message.length);
}

/**
 * What went wrong and where, without anyone's details. A failed query's message holds the values
 * being saved (names, phone numbers, health notes), so messages are left out unless they are safe.
 */
export function describeError(error: unknown, depth = 0): Described {
	if (!(error instanceof Error)) return { name: typeof error };
	const { code, table, constraint } = error as unknown as Record<string, unknown>;
	const at = framesOf(error)
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => /^at .*:\d+:\d+\)?$/.test(line))
		.slice(0, 8);
	return {
		name: error.name,
		message: CODE_MISTAKES.has(error.name) ? error.message.slice(0, 300) : undefined,
		code: text(code),
		table: text(table),
		constraint: text(constraint),
		at: at.length ? at : undefined,
		cause: error.cause && depth < 3 ? describeError(error.cause, depth + 1) : undefined
	};
}

/** Writes one line to the server's log (Cloudflare → Workers → hdyogfit → Logs). */
export function logError(what: string, error: unknown, details: Record<string, unknown> = {}) {
	console.error(JSON.stringify({ what, ...details, error: describeError(error) }));
}
