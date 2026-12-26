import { neonConfig } from '@neondatabase/serverless';

/**
 * How many times `work` waits for the database, one after another; questions asked together
 * count once. Each wait is a trip to the database, so this is what makes a page slow far from
 * it. Only sees single statements, not what happens inside a transaction.
 */
export async function countRounds(work: () => Promise<unknown>) {
	const original = neonConfig.fetchFunction as typeof fetch | undefined;
	let rounds = 0;
	let running = 0;
	let waiting: (() => void)[] = [];
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Lets everything asked by now go at once, when the previous round has been answered.
	const settle = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (running || !waiting.length) return;
			rounds++;
			const round = waiting;
			waiting = [];
			running = round.length;
			for (const go of round) go();
		}, 10);
	};
	neonConfig.fetchFunction = async (...request: Parameters<typeof fetch>) => {
		await new Promise<void>((go) => {
			waiting.push(go);
			settle();
		});
		try {
			return await fetch(...request);
		} finally {
			running--;
			settle();
		}
	};
	try {
		await work();
	} finally {
		clearTimeout(timer);
		neonConfig.fetchFunction = original;
	}
	return rounds;
}
