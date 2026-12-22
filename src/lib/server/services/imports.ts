/**
 * The one-time move of the studio's Excel ledger into the app (docs/MIGRATION.md), run by
 * scripts/import-ledger.ts. The workbook is staged with every row kept for tracing, the owners
 * answer the questions the plan raises, and the plan is applied a few records at a time. Each record is linked to its import key, so applying again,
 * or uploading a later copy of the workbook, never makes anything twice.
 */
import { and, asc, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import {
	batch,
	importDecision,
	importLink,
	importRow,
	importRun,
	member,
	membership,
	membershipPeriod,
	packagePrice
} from '../db/schema';
import { nextRenewal } from '#lib/domain/billing.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { readLedger, type LedgerData } from '#lib/import/ledger.ts';
import {
	CHOICES,
	planImport,
	type Choice,
	type Decision,
	type ImportPlan,
	type ImportSettings,
	type PlannedPlan
} from '#lib/import/plan.ts';
import type { Workbook } from '#lib/import/xlsx-read.ts';
import { audit } from './audit';
import { ForbiddenError, RuleError } from './errors';
import { recordExpense } from './finance';
import { partyOfMember } from './ledger';
import { contactPhone } from './contacts';
import { registerMember, setMemberStatus } from './members';
import { addPeriod, createMembership, endMembership } from './memberships';
import { recordPayment } from './payments';
import { cashByMonth } from './reports';

/** Lets a service that opens its own transaction run inside ours, so a record and its link commit together. */
/** The import runs from scripts/import-ledger.ts as an owner; there is no screen for it. */
function ownerOnly(actor: Actor) {
	if (actor.role !== 'owner') throw new ForbiddenError('import');
}

const within = (tx: Db): Database => ({ db: tx, transaction: (fn) => fn(tx) });

/** The same import key always gives the same id, so a retried payment is recognised. */
async function stableId(key: string) {
	const digest = new Uint8Array(
		await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`hyf-import:${key}`))
	);
	digest[6] = (digest[6] & 0x0f) | 0x50;
	digest[8] = (digest[8] & 0x3f) | 0x80;
	const hex = [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function getRun(db: Db, runId: string) {
	const [run] = await db.select().from(importRun).where(eq(importRun.id, runId));
	if (!run) throw new RuleError('not_found');
	return {
		...run,
		data: run.data as LedgerData,
		settings: {
			juniorBatchId: null,
			seniorBatchId: null,
			...(run.settings as object)
		} as ImportSettings,
		failures: run.failures as Record<string, string>
	};
}

async function links(db: Db) {
	const rows = await db.select({ key: importLink.key, id: importLink.entityId }).from(importLink);
	return new Map(rows.map((r) => [r.key, r.id]));
}

/** Works out the plan for a run against what the app holds now. */
async function planFor(db: Db, runId: string) {
	const run = await getRun(db, runId);
	const [members, prices, batches, decisions, linked] = await Promise.all([
		db
			.select({
				id: member.id,
				fullName: member.fullName,
				phone: contactPhone,
				category: member.category
			})
			.from(member),
		db
			.select({
				packageId: packagePrice.packageId,
				effectiveFrom: packagePrice.effectiveFrom,
				monthlyPaise: packagePrice.monthlyPaise
			})
			.from(packagePrice),
		db.select({ id: batch.id, name: batch.name }).from(batch).orderBy(asc(batch.name)),
		db
			.select({
				key: importDecision.key,
				choice: importDecision.choice,
				target: importDecision.target
			})
			.from(importDecision),
		links(db)
	]);
	const plan = planImport(
		run.data,
		{ members, prices, batches, linked },
		decisions as Decision[],
		run.settings
	);
	return { run, plan, linked, batches };
}

// ---- Staging and decisions ------------------------------------------------------------------

export async function stageImport(
	database: Database,
	actor: Actor,
	input: { fileName: string; fingerprint: string; workbook: Workbook }
) {
	ownerOnly(actor);
	const data = readLedger(input.workbook);
	return database.transaction(async (tx) => {
		// Default batches carry over from the last upload.
		const [last] = await tx
			.select({ settings: importRun.settings })
			.from(importRun)
			.orderBy(desc(importRun.createdAt))
			.limit(1);
		const [run] = await tx
			.insert(importRun)
			.values({
				fileName: input.fileName.slice(0, 200),
				fingerprint: input.fingerprint,
				data,
				settings: last?.settings ?? {},
				createdBy: actor.userId
			})
			.returning({ id: importRun.id });
		const rows = input.workbook.sheets.flatMap((sheet) =>
			sheet.rows.map((r) => ({ runId: run.id, sheet: sheet.name, row: r.n, values: r.cells }))
		);
		for (let i = 0; i < rows.length; i += 500) {
			await tx.insert(importRow).values(rows.slice(i, i + 500));
		}
		await audit(tx, actor, { action: 'import.stage', entity: 'import_run', entityId: run.id });
		return run;
	});
}

export async function setImportBatches(
	database: Database,
	actor: Actor,
	runId: string,
	settings: ImportSettings
) {
	ownerOnly(actor);
	await database.transaction(async (tx) => {
		const ids = [settings.juniorBatchId, settings.seniorBatchId].filter((x): x is string => !!x);
		const found = ids.length
			? await tx.select({ id: batch.id }).from(batch).where(inArray(batch.id, ids))
			: [];
		if (found.length !== new Set(ids).size) throw new RuleError('not_found', 'batch');
		await tx.update(importRun).set({ settings }).where(eq(importRun.id, runId));
	});
}

/** Records the owners' answer to one question; `choice: null` takes the answer back. */
export async function decideImport(
	database: Database,
	actor: Actor,
	input: { key: string; choice: Choice | null; target?: string | null }
) {
	ownerOnly(actor);
	if (input.choice !== null && !CHOICES.includes(input.choice)) {
		throw new RuleError('invalid_choice', 'choice');
	}
	await database.transaction(async (tx) => {
		if (input.choice === null) {
			await tx.delete(importDecision).where(eq(importDecision.key, input.key));
			return;
		}
		const values = {
			choice: input.choice,
			target: input.target ?? null,
			decidedBy: actor.userId,
			decidedAt: new Date()
		};
		await tx
			.insert(importDecision)
			.values({ key: input.key, ...values })
			.onConflictDoUpdate({ target: importDecision.key, set: values });
	});
}

function summarise(plan: ImportPlan, linked: Map<string, string>) {
	const months = plan.plans.flatMap((p) => p.months);
	return {
		newMembers: plan.members.filter((m) => !m.existingId).length,
		knownMembers: plan.members.filter((m) => m.existingId).length,
		plans: plan.plans.length,
		months: months.length,
		monthsImported: months.filter((m) => linked.has(m.key)).length,
		receipts: plan.receipts.length,
		receiptsImported: plan.receipts.filter((r) => linked.has(r.key)).length,
		expenses: plan.expenses.length,
		expensesImported: plan.expenses.filter((e) => linked.has(e.key)).length,
		leavers: plan.leavers.length
	};
}

/** Everything the import pages show: the counts and the questions. */
export async function importOverview(db: Db, actor: Actor, runId: string) {
	ownerOnly(actor);
	const { run, plan, linked, batches } = await planFor(db, runId);
	const [earlier] = await db
		.select({ id: importRun.id })
		.from(importRun)
		.where(
			and(
				eq(importRun.fingerprint, run.fingerprint),
				ne(importRun.id, run.id),
				lt(importRun.createdAt, run.createdAt)
			)
		)
		.limit(1);
	const steps = pendingSteps(plan, linked, run.failures);
	// Receipts and expenses brought in before that this file no longer has: changed or removed in
	// Excel. The app keeps them; the owners check them by hand.
	const inFile = new Set([
		...run.data.receipts.map((r) => r.key),
		...run.data.expenses.map((e) => e.key)
	]);
	const gone = [...linked.keys()].filter(
		(k) => (k.startsWith('receipt:') || k.startsWith('expense:')) && !inFile.has(k)
	);
	return {
		run: {
			id: run.id,
			fileName: run.fileName,
			createdAt: run.createdAt,
			appliedAt: run.appliedAt,
			settings: run.settings
		},
		seenBefore: Boolean(earlier),
		batches,
		summary: summarise(plan, linked),
		issues: plan.issues,
		/** Questions with a real choice still unanswered; rows that can only be left out are not counted. */
		open: plan.issues.filter((i) => !i.decided && i.choices.length > 1).length,
		toApply: steps.length,
		gone,
		failures: Object.entries(run.failures).map(([key, code]) => ({ key, code }))
	};
}

/** The import runs on the latest upload; older ones are kept for tracing. */
export async function latestImport(db: Db, actor: Actor) {
	ownerOnly(actor);
	const [run] = await db
		.select({ id: importRun.id })
		.from(importRun)
		.orderBy(desc(importRun.createdAt))
		.limit(1);
	return run?.id ?? null;
}

// ---- Applying ----------------------------------------------------------------------------

type Step =
	| { kind: 'member'; key: string; item: ImportPlan['members'][number] }
	| { kind: 'plan'; key: string; item: PlannedPlan }
	| { kind: 'receipt'; key: string; item: ImportPlan['receipts'][number] }
	| { kind: 'expense'; key: string; item: ImportPlan['expenses'][number] }
	| { kind: 'leaver'; key: string; memberKey: string };

/** What is still to do, in the order it must happen: people, then their plans, then money. */
function pendingSteps(
	plan: ImportPlan,
	linked: Map<string, string>,
	failures: Record<string, string>
): Step[] {
	const planDone = (p: PlannedPlan) =>
		linked.has(p.key) &&
		p.months.every((m) => linked.has(m.key)) &&
		(!p.endsOn || linked.has(`end:${p.key}`));
	const steps: Step[] = [
		...plan.members
			.filter((m) => !linked.has(m.key))
			// People already in the app first, so a new sibling joins their family.
			.sort((a, b) => Number(!a.existingId) - Number(!b.existingId))
			.map((item) => ({ kind: 'member' as const, key: item.key, item })),
		...plan.plans
			.filter((p) => !planDone(p))
			.sort((a, b) => a.anchor.localeCompare(b.anchor))
			.map((item) => ({ kind: 'plan' as const, key: item.key, item })),
		...plan.receipts
			.filter((r) => !linked.has(r.key))
			.sort((a, b) => a.source.paidOn.localeCompare(b.source.paidOn))
			.map((item) => ({ kind: 'receipt' as const, key: item.key, item })),
		...plan.expenses
			.filter((e) => !linked.has(e.key))
			.map((item) => ({ kind: 'expense' as const, key: item.key, item })),
		...plan.leavers
			.filter((k) => !linked.has(`left:${k}`))
			.map((memberKey) => ({ kind: 'leaver' as const, key: `left:${memberKey}`, memberKey }))
	];
	return steps.filter((s) => !(s.key in failures) && !stepDone(s, linked));
}

/** Whether a step has nothing left to do, judged by the links. */
function stepDone(step: Step, linked: Map<string, string>) {
	if (step.kind !== 'plan') return linked.has(step.key);
	const p = step.item;
	return (
		linked.has(p.key) &&
		p.months.every((m) => linked.has(m.key)) &&
		(!p.endsOn || linked.has(`end:${p.key}`))
	);
}

class StepError extends Error {}

async function runStep(
	tx: Db,
	actor: Actor,
	step: Step,
	plan: ImportPlan,
	linked: Map<string, string>,
	batches: { id: string; name: string }[],
	runId: string
) {
	const database = within(tx);
	const link = async (key: string, entity: string, entityId: string) => {
		// A plain insert: a key linked twice is an error, never a silent replacement.
		await tx.insert(importLink).values({ key, entity, entityId, runId });
		linked.set(key, entityId);
	};
	const memberId = (key: string) => {
		const id = key.startsWith('id:') ? key.slice(3) : linked.get(key);
		if (!id) throw new StepError('member_missing');
		return id;
	};

	switch (step.kind) {
		case 'member': {
			const { source, existingId } = step.item;
			if (existingId) {
				await link(step.key, 'member', existingId);
				// Siblings brought in later join this person's family.
				if (source.familyKey && !linked.has(source.familyKey)) {
					const [row] = await tx
						.select({ familyId: member.familyId })
						.from(member)
						.where(eq(member.id, existingId));
					if (row?.familyId) await link(source.familyKey, 'family', row.familyId);
				}
				return;
			}
			// A receipt's session that names a batch exactly puts the person in that batch.
			const session = plan.receipts.find((r) => r.memberKey === step.key && r.source.session)
				?.source.session;
			const named = batches.find((b) => b.name.trim().toLowerCase() === session?.toLowerCase());
			const batchId = named?.id ?? step.item.batchId;
			if (!batchId) throw new StepError('import_needs_batches');
			// The plan holds back anyone without a joining date the owners agreed to.
			const joiningDate = step.item.joiningDate;
			if (!joiningDate) throw new StepError('no_joining_date');
			const familyId = source.familyKey ? linked.get(source.familyKey) : undefined;
			// Only guardians hold a kid's numbers: don't drop one that belongs to none of them.
			const kid = source.category === 'junior';
			if (kid && !source.guardians.some((g) => g.phone === source.phone)) {
				throw new StepError('kid_phone_without_guardian');
			}
			// The sheet doesn't say whose a kid's email is, and it decides who can sign in: leave it
			// to the owners rather than guess.
			if (kid && source.email) {
				throw new StepError('kid_email_guardian_unknown');
			}
			const created = await registerMember(database, actor, {
				fullName: source.fullName,
				phone: kid ? null : source.phone!,
				joiningDate,
				category: source.category,
				defaultBatchId: batchId,
				family: familyId
					? { kind: 'existing', familyId }
					: source.familyKey
						? { kind: 'new', name: source.familyName ?? source.fullName }
						: { kind: 'none' },
				guardians: kid
					? source.guardians.map((g) => ({ ...g, email: null }))
					: source.emergencyPhone
						? [{ phone: source.emergencyPhone }]
						: [],
				email: kid ? null : source.email,
				dateOfBirth: source.dateOfBirth,
				address: source.address
			});
			await link(step.key, 'member', created.id);
			if (source.familyKey && !familyId) {
				const [row] = await tx
					.select({ familyId: member.familyId })
					.from(member)
					.where(eq(member.id, created.id));
				if (row?.familyId) await link(source.familyKey, 'family', row.familyId);
			}
			return;
		}
		case 'plan': {
			const p = step.item;
			const id = memberId(p.memberKey);
			const special = (m: PlannedPlan['months'][number]) =>
				m.amountPaise === m.pricePaise ? null : m.amountPaise;
			let membershipId = linked.get(p.key);
			if (!membershipId) {
				const first = p.months[0];
				const created = await createMembership(database, actor, {
					kind: 'monthly',
					packageId: p.packageId,
					memberIds: [id],
					startDate: p.anchor,
					customRatePaise: special(first)
				});
				membershipId = created.id;
				await link(p.key, 'membership', membershipId);
				const [period] = await tx
					.select({ id: membershipPeriod.id })
					.from(membershipPeriod)
					.where(eq(membershipPeriod.membershipId, membershipId));
				await link(first.key, 'period', period.id);
			}
			for (const m of p.months.filter((x) => !linked.has(x.key))) {
				const period = await addPeriod(tx, actor, {
					membershipId,
					packageId: p.packageId,
					customRatePaise: special(m),
					anchor: p.anchor,
					from: m.from
				});
				await link(m.key, 'period', period.id);
			}
			// Renewals carry on at the rate of the last month the workbook shows.
			await tx
				.update(membership)
				.set({ customRatePaise: special(p.months.at(-1)!) })
				.where(eq(membership.id, membershipId));
			// A plan ended before months were added (say, by an earlier upload) is reopened up to
			// where the workbook now says it ends.
			const [current] = await tx
				.select({ endedOn: membership.endedOn })
				.from(membership)
				.where(eq(membership.id, membershipId));
			const paidTo = nextRenewal(p.anchor, p.months.at(-1)!.from);
			if (current?.endedOn && current.endedOn < paidTo) {
				await tx
					.update(membership)
					.set({ endedOn: p.endsOn })
					.where(eq(membership.id, membershipId));
				if (!p.endsOn) {
					await tx.delete(importLink).where(eq(importLink.key, `end:${p.key}`));
					linked.delete(`end:${p.key}`);
				}
				await audit(tx, actor, {
					action: 'membership.reopen',
					entity: 'membership',
					entityId: membershipId,
					reason: 'Imported from Excel',
					data: { endedOn: p.endsOn }
				});
			}
			if (p.endsOn && !linked.has(`end:${p.key}`)) {
				await endMembership(database, actor, membershipId, p.endsOn, 'Imported from Excel');
				await link(`end:${p.key}`, 'membership', membershipId);
			}
			return;
		}
		case 'receipt': {
			const r = step.item.source;
			const payment = await recordPayment(database, actor, {
				opId: await stableId(step.key),
				party: await partyOfMember(tx, memberId(step.item.memberKey)),
				receivedOn: r.paidOn,
				cashPaise: r.method === 'cash' ? r.amountPaise : 0,
				upiPaise: r.method === 'upi' ? r.amountPaise : 0,
				note: `Excel ${r.ref.sheet} row ${r.ref.row}`
			});
			return link(step.key, 'payment', payment.id);
		}
		case 'expense': {
			const e = step.item;
			const created = await recordExpense(database, actor, {
				opId: await stableId(step.key),
				spentOn: e.spentOn,
				category: 'expense:other',
				amountPaise: e.amountPaise,
				method: e.method,
				payee: e.particulars.slice(0, 200),
				note: `Excel ${e.ref.sheet} row ${e.ref.row}`
			});
			return link(step.key, 'expense', created.id);
		}
		case 'leaver': {
			const id = memberId(step.memberKey);
			await setMemberStatus(database, actor, id, 'inactive', 'Marked LEFT in the Excel ledger');
			return link(step.key, 'member', id);
		}
	}
}

/**
 * Applies up to `limit` records of the plan. Questions not yet answered are left out; a later
 * call, after they are answered, adds them. A record that fails is noted and skipped.
 */
export async function applyImport(database: Database, actor: Actor, runId: string, limit = 25) {
	ownerOnly(actor);
	const { run, plan, linked, batches } = await planFor(database.db, runId);
	const steps = pendingSteps(plan, linked, run.failures);
	if (steps.some((s) => s.kind === 'member' && !s.item.existingId && !s.item.batchId)) {
		throw new RuleError('import_needs_batches');
	}
	const failures = { ...run.failures };
	let done = 0;
	for (const step of steps.slice(0, limit)) {
		const before = new Set(linked.keys());
		try {
			const ran = await database.transaction(async (tx) => {
				// One import step at a time, studio-wide, and only if nobody did it meanwhile.
				await tx.execute(sql`select pg_advisory_xact_lock(hashtext('hyf-import'))`);
				const fresh = await links(tx);
				linked.clear();
				for (const [k, v] of fresh) linked.set(k, v);
				if (stepDone(step, linked)) return false;
				await runStep(tx, actor, step, plan, linked, batches, runId);
				return true;
			});
			if (ran) done++;
		} catch (e) {
			// Links made inside the failed transaction were rolled back with it.
			for (const key of [...linked.keys()]) if (!before.has(key)) linked.delete(key);
			for (const [k, v] of await links(database.db)) linked.set(k, v);
			failures[step.key] =
				e instanceof RuleError || e instanceof StepError ? e.message : 'unexpected';
			if (!(e instanceof RuleError || e instanceof StepError)) console.error('import step', e);
		}
	}
	const remaining = pendingSteps(plan, await links(database.db), failures).length;
	await database.db
		.update(importRun)
		.set({ failures, ...(remaining === 0 ? { appliedAt: new Date() } : {}) })
		.where(eq(importRun.id, runId));
	return {
		done,
		remaining,
		failures: Object.entries(failures).map(([key, code]) => ({ key, code }))
	};
}

/** Clears the failures of a run so they are tried again. */
export async function retryImportFailures(database: Database, actor: Actor, runId: string) {
	ownerOnly(actor);
	await database.db.update(importRun).set({ failures: {} }).where(eq(importRun.id, runId));
}

// ---- Checking against Excel ----------------------------------------------------------------

/** Month by month: the Ledger sheet, the Receipts sheet and the app, side by side. */
export async function reconcileImport(db: Db, actor: Actor, runId: string) {
	ownerOnly(actor);
	const { run, plan, linked } = await planFor(db, runId);
	const data = run.data;
	const monthList = [
		...new Set([
			...data.months.map((m) => m.month),
			...data.receipts.map((r) => r.paidOn.slice(0, 7)),
			...data.expenses.map((e) => e.spentOn.slice(0, 7))
		])
	].sort();
	const app = monthList.length ? await cashByMonth(db, monthList) : [];
	const sum = (list: { amountPaise: number }[]) => list.reduce((s, x) => s + x.amountPaise, 0);
	return {
		months: monthList.map((month, i) => {
			const excel = data.months.find((m) => m.month === month);
			const receipts = data.receipts.filter((r) => r.paidOn.startsWith(month));
			return {
				month,
				excel: {
					cash: excel?.cashPaise ?? 0,
					upi: excel?.upiPaise ?? 0,
					expenses: excel?.expensePaise ?? 0
				},
				receiptsSheet: {
					cash: sum(receipts.filter((r) => r.method === 'cash')),
					upi: sum(receipts.filter((r) => r.method === 'upi'))
				},
				app: { cash: app[i].cash, upi: app[i].upi, expenses: app[i].expenses }
			};
		}),
		paidMonths: {
			excel: data.feeMonths.filter((f) => f.status === 'paid').length,
			imported: plan.plans.flatMap((p) => p.months).filter((m) => linked.has(m.key)).length
		}
	};
}
