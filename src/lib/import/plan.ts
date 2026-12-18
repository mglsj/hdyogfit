/**
 * Decides what the import will create from the workbook's records, the members already in the
 * app and the owners' decisions. Anything unclear becomes a question for the owners and is left
 * out until they answer: names are never merged on spelling alone, rates never guessed, and a
 * Paid flag never becomes a payment.
 */
import { nextRenewal } from '#lib/domain/billing.ts';
import type { StudioDate } from '#lib/domain/calendar.ts';
import {
	nameKey,
	type Category,
	type LedgerData,
	type LedgerExpense,
	type LedgerMember,
	type LedgerReceipt,
	type ProblemCode,
	type Ref
} from './ledger';

export type ExistingMember = {
	id: string;
	fullName: string;
	phone: string | null;
	category: Category;
};
export type Price = { packageId: string; effectiveFrom: StudioDate; monthlyPaise: number };
export type Batch = { id: string; name: string };
export type ImportSettings = { juniorBatchId: string | null; seniorBatchId: string | null };

/** What the app already knows: its members, prices, batches and what earlier imports made. */
export type Existing = {
	members: ExistingMember[];
	prices: Price[];
	batches: Batch[];
	/** Import keys already applied, to the record they made. */
	linked: Map<string, string>;
};

/**
 * member: this person (target is an import key or `id:<member id>`); new: a new member;
 * skip: leave it out; owed: bill it without a payment; receipt/price: which amount to bill;
 * first_month: take the first paid month's start as the joining date.
 */
export type Choice = 'member' | 'new' | 'skip' | 'owed' | 'receipt' | 'price' | 'first_month';
export const CHOICES: Choice[] = [
	'member',
	'new',
	'skip',
	'owed',
	'receipt',
	'price',
	'first_month'
];
export type Decision = { key: string; choice: Choice; target?: string | null };

export type IssueCode =
	| ProblemCode
	| 'unknown_name'
	| 'maybe_existing'
	| 'paid_no_receipt'
	| 'amount_differs'
	| 'no_price'
	| 'missing_start'
	| 'missing_joining'
	| 'linked_conflict';

export type Issue = {
	key: string;
	ref: Ref;
	code: IssueCode;
	name?: string;
	month?: string;
	date?: StudioDate;
	receiptPaise?: number;
	pricePaise?: number;
	candidates: { target: string; name: string }[];
	choices: Choice[];
	decided: Decision | null;
};

export type PlannedMember = {
	key: string;
	source: LedgerMember;
	/** Already in the app: nothing to create. */
	existingId: string | null;
	batchId: string | null;
	/** From the member list, or the owners' choice; never a payment date. */
	joiningDate: StudioDate | null;
};
export type PlannedMonth = {
	key: string;
	month: string;
	from: StudioDate;
	amountPaise: number;
	/** The package price that day, to tell a special rate from the usual one. */
	pricePaise: number | null;
};
export type PlannedPlan = {
	key: string;
	memberKey: string;
	packageId: Category;
	anchor: StudioDate;
	months: PlannedMonth[];
	/** The day after the last covered day, when the run of paid months stopped. */
	endsOn: StudioDate | null;
};
export type PlannedReceipt = { key: string; source: LedgerReceipt; memberKey: string };

export type ImportPlan = {
	members: PlannedMember[];
	plans: PlannedPlan[];
	/** Members whose last flag is LEFT. */
	leavers: string[];
	receipts: PlannedReceipt[];
	expenses: LedgerExpense[];
	issues: Issue[];
};

/** Edit distance, to suggest likely spellings (never to decide). */
function distance(a: string, b: string) {
	const row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		let prev = row[0];
		row[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const next = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
			prev = row[j];
			row[j] = next;
		}
	}
	return row[b.length];
}

const alike = (a: string, b: string) =>
	distance(a, b) <= 2 ||
	a.split(' ').some((word) => word.length > 2 && b.split(' ').includes(word));

export function planImport(
	data: LedgerData,
	existing: Existing,
	decisions: Decision[],
	settings: ImportSettings
): ImportPlan {
	const decided = new Map(decisions.map((d) => [d.key, d]));
	const issues: Issue[] = [];
	const ask = (
		issue: Omit<Issue, 'decided' | 'candidates'> & Partial<Pick<Issue, 'candidates'>>
	) => {
		const decision = decided.get(issue.key) ?? null;
		const valid = decision && issue.choices.includes(decision.choice) ? decision : null;
		issues.push({ candidates: [], ...issue, decided: valid });
		return valid;
	};

	for (const p of data.problems) {
		ask({
			key: `problem:${p.ref.sheet}:${p.ref.row}:${p.code}`,
			ref: p.ref,
			code: p.code,
			choices: ['skip']
		});
	}

	// ---- People --------------------------------------------------------------------------
	const people = new Map<string, PlannedMember>();
	/** People waiting for the owners: their names are not asked about again elsewhere. */
	const held = new Set<string>();
	for (const source of data.members) {
		const batchId = source.category === 'junior' ? settings.juniorBatchId : settings.seniorBatchId;
		const add = (existingId: string | null) =>
			people.set(source.key, {
				key: source.key,
				source,
				existingId,
				batchId,
				joiningDate: source.joiningDate
			});
		const linked = existing.linked.get(source.key);
		if (linked) {
			// The same name on a different number may be someone else: the owners decide.
			const before = existing.members.find((m) => m.id === linked);
			const numbers = [source.phone, ...source.guardians.map((g) => g.phone)];
			if (!before || !source.phone || numbers.includes(before.phone)) {
				add(linked);
				continue;
			}
			const d = ask({
				key: `relink:${source.key}:${source.phone}`,
				ref: source.ref,
				code: 'linked_conflict',
				name: source.fullName,
				candidates: [{ target: `id:${before.id}`, name: before.fullName }],
				choices: ['member', 'skip']
			});
			if (d?.choice === 'member') add(linked);
			else held.add(`${source.category}:${source.nameKey}`);
			continue;
		}
		if (!source.phone || (source.category === 'junior' && !source.guardians.length)) continue;
		const same = existing.members.find(
			(m) => nameKey(m.fullName) === source.nameKey && m.phone === source.phone
		);
		if (same) {
			add(same.id);
			continue;
		}
		const similar = existing.members.filter(
			(m) =>
				m.category === source.category &&
				(nameKey(m.fullName) === source.nameKey ||
					// A near-identical spelling on the same number; a shared surname alone is a sibling.
					(m.phone === source.phone && distance(nameKey(m.fullName), source.nameKey) <= 2))
		);
		if (similar.length) {
			const d = ask({
				key: `existing:${source.key}`,
				ref: source.ref,
				code: 'maybe_existing',
				name: source.fullName,
				candidates: similar.map((m) => ({ target: `id:${m.id}`, name: m.fullName })),
				choices: ['member', 'new', 'skip']
			});
			if (d?.choice === 'member' && d.target?.startsWith('id:')) add(d.target.slice(3));
			else if (d?.choice === 'new') add(null);
			else held.add(`${source.category}:${source.nameKey}`);
			continue;
		}
		add(null);
	}

	/** Who a name in Receipts or a fee sheet means: one exact match, or the owners' answer. */
	const resolved = new Map<string, string | null>();
	function whoIs(name: string, ref: Ref, category?: Category): string | null {
		const key = nameKey(name);
		const cacheKey = `${category ?? ''}:${key}`;
		if (resolved.has(cacheKey)) return resolved.get(cacheKey)!;
		const waiting = category
			? held.has(`${category}:${key}`)
			: held.has(`junior:${key}`) || held.has(`senior:${key}`);
		if (waiting) {
			resolved.set(cacheKey, null);
			return null;
		}
		const exact = [...people.values()].filter(
			(p) => p.source.nameKey === key && (!category || p.source.category === category)
		);
		let answer: string | null = null;
		if (exact.length === 1) answer = exact[0].key;
		else {
			const candidates = [
				...[...people.values()]
					.filter((p) => alike(p.source.nameKey, key))
					.map((p) => ({ target: p.key, name: p.source.fullName })),
				...existing.members
					.filter((m) => alike(nameKey(m.fullName), key))
					.filter((m) => ![...people.values()].some((p) => p.existingId === m.id))
					.map((m) => ({ target: `id:${m.id}`, name: m.fullName }))
			];
			const d = ask({
				key: `name:${key}`,
				ref,
				code: 'unknown_name',
				name,
				candidates,
				choices: ['member', 'skip']
			});
			if (d?.choice === 'member' && d.target) answer = d.target;
		}
		resolved.set(cacheKey, answer);
		return answer;
	}

	// Plans are made only for people the import knows: their own record or an existing member.
	const usable = (target: string | null) =>
		target !== null && (target.startsWith('id:') || people.has(target));

	// ---- Receipts -------------------------------------------------------------------------
	const receipts: PlannedReceipt[] = [];
	for (const r of data.receipts) {
		const who = whoIs(r.name, r.ref);
		if (usable(who)) receipts.push({ key: r.key, source: r, memberKey: who! });
	}

	// ---- Monthly plans from the fee flags ---------------------------------------------------
	const priceOn = (packageId: Category, date: StudioDate) =>
		existing.prices
			.filter((p) => p.packageId === packageId && p.effectiveFrom <= date)
			.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]?.monthlyPaise;
	const paidFor = new Map<string, number>();
	for (const r of receipts) {
		if (!r.source.feeMonth) continue;
		const k = `${r.memberKey}|${r.source.feeMonth}`;
		paidFor.set(k, (paidFor.get(k) ?? 0) + r.source.amountPaise);
	}

	/** The name as the member list spells it, not the fee sheet's capitals. */
	const nameOf = (memberKey: string, fallback: string) =>
		people.get(memberKey)?.source.fullName ??
		existing.members.find((m) => `id:${m.id}` === memberKey)?.fullName ??
		fallback;

	/** What to bill for a paid month: the price, the receipts, or the owners' choice. */
	function monthAmount(
		memberKey: string,
		f: (typeof data.feeMonths)[number],
		from: StudioDate,
		key: string,
		packageId: Category
	): { amount: number | null; waiting: boolean } {
		const answer = (d: Decision | null, amount: number | null) => ({
			amount: d ? amount : null,
			waiting: !d
		});
		const receipt = paidFor.get(`${memberKey}|${f.month}`) ?? 0;
		const price = priceOn(packageId, from);
		const base = { key, ref: f.ref, name: nameOf(memberKey, f.name), month: f.month };
		if (!receipt && !price) {
			ask({ ...base, code: 'no_price', choices: ['skip'] });
			return { amount: null, waiting: false };
		}
		if (!receipt) {
			const d = ask({
				...base,
				code: 'paid_no_receipt',
				pricePaise: price,
				choices: ['owed', 'skip']
			});
			return answer(d, d?.choice === 'owed' ? price : null);
		}
		if (!price) {
			const d = ask({
				...base,
				code: 'no_price',
				receiptPaise: receipt,
				choices: ['receipt', 'skip']
			});
			return answer(d, d?.choice === 'receipt' ? receipt : null);
		}
		if (receipt === price) return { amount: price, waiting: false };
		const d = ask({
			...base,
			code: 'amount_differs',
			receiptPaise: receipt,
			pricePaise: price,
			choices: ['receipt', 'price', 'skip']
		});
		return answer(d, d?.choice === 'receipt' ? receipt : d?.choice === 'price' ? price : null);
	}

	const byPerson = new Map<string, typeof data.feeMonths>();
	for (const f of data.feeMonths) {
		const who = whoIs(f.name, f.ref, f.category);
		if (!usable(who)) continue;
		byPerson.set(who!, [...(byPerson.get(who!) ?? []), f]);
	}

	const plans: PlannedPlan[] = [];
	const leavers: string[] = [];
	for (const [memberKey, months] of byPerson) {
		months.sort((a, b) => a.month.localeCompare(b.month));
		const packageId = months[0].category;
		const state: { run: PlannedPlan | null; to: StudioDate | null } = { run: null, to: null };
		const close = () => {
			if (state.run) {
				state.run.endsOn = state.to;
				plans.push(state.run);
			}
			state.run = null;
			state.to = null;
		};
		// A month waiting for an answer pauses the plan there: nothing after it is decided yet.
		let paused = false;
		for (const [i, f] of months.entries()) {
			const later = months.slice(i + 1).some((m) => m.status !== 'unknown');
			if (f.status !== 'paid') {
				// Blank is unknown: at the end it may simply not be filled in yet.
				if (f.status !== 'unknown' || later) close();
				continue;
			}
			const monthKey = `month:${memberKey}:${f.month}`;
			// A month with no start day follows straight on from the month before, if there was one.
			const from = f.date ?? state.to;
			if (!from) {
				ask({
					key: monthKey,
					ref: f.ref,
					code: 'missing_start',
					name: nameOf(memberKey, f.name),
					month: f.month,
					choices: ['skip']
				});
				close();
				continue;
			}
			const { amount, waiting } = monthAmount(memberKey, f, from, monthKey, packageId);
			if (waiting) {
				paused = true;
				break;
			}
			if (amount === null) {
				close();
				continue;
			}
			if (!state.run || from !== state.to) {
				close();
				state.run = {
					key: `plan:${memberKey}:${from}`,
					memberKey,
					packageId,
					anchor: from,
					months: [],
					endsOn: null
				};
			}
			state.run.months.push({
				key: monthKey,
				month: f.month,
				from,
				amountPaise: amount,
				pricePaise: priceOn(packageId, from) ?? null
			});
			state.to = nextRenewal(state.run.anchor, from);
		}
		const last = months.findLast((m) => m.status !== 'unknown');
		if (paused) {
			if (state.run) plans.push(state.run);
		} else if (last?.status === 'left') {
			close();
			leavers.push(memberKey);
		} else if (state.run) plans.push(state.run);
	}

	// ---- Joining dates: from the member list, or the owners' choice -------------------------
	const blocked = new Set<string>();
	for (const person of people.values()) {
		if (person.existingId || person.joiningDate) continue;
		const first = plans
			.filter((p) => p.memberKey === person.key)
			.map((p) => p.anchor)
			.sort()[0];
		const d = ask({
			key: `joining:${person.key}`,
			ref: person.source.ref,
			code: 'missing_joining',
			name: person.source.fullName,
			date: first,
			choices: first ? ['first_month', 'skip'] : ['skip']
		});
		if (d?.choice === 'first_month' && first) person.joiningDate = first;
		else blocked.add(person.key);
	}
	const open = (memberKey: string) => !blocked.has(memberKey);

	return {
		members: [...people.values()].filter((p) => open(p.key)),
		plans: plans.filter((p) => open(p.memberKey)),
		leavers: leavers.filter(open),
		receipts: receipts.filter((r) => open(r.memberKey)),
		expenses: data.expenses,
		issues
	};
}
