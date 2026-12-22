// One-time import of the studio's Excel ledger into the database in DATABASE_URL (.env).
//
//   bun scripts/import-ledger.ts "Yoga Ledger 2026-27.xlsx"
//
// Asks the questions only a person can answer (unclear names, amounts that differ from the
// price, ...), brings everything in, then prints the month-by-month check against Excel.
// Safe to run again: answers are remembered and nothing is added twice. See docs/MIGRATION.md.
// The output shows real member names: keep it on this computer.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { createDatabase } from '../src/lib/server/db/client';
import { useLocalDatabase } from './local-db';
import { userProfile } from '../src/lib/server/db/schema';
import { formatRupees } from '../src/lib/domain/pricing';
import type { Actor } from '../src/lib/domain/permissions';
import { fingerprint, readWorkbook } from '../src/lib/import/xlsx-read';
import { answers, monthLabel, questionText } from '../src/lib/import/questions';
import {
	applyImport,
	decideImport,
	importOverview,
	reconcileImport,
	retryImportFailures,
	setImportBatches,
	stageImport
} from '../src/lib/server/services/imports';

const path = process.argv[2];
if (!path) {
	console.log('Usage: bun scripts/import-ledger.ts "<workbook.xlsx>"');
	process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) throw Error('DATABASE_URL is not set (see .env)');
await useLocalDatabase(url);
const database = createDatabase(url);

function ask(question: string): string {
	return (prompt(question) ?? '').trim();
}

/** A number from 1 to `count`, or null for Enter. */
function pick(question: string, count: number): number | null {
	for (;;) {
		const answer = ask(question);
		if (answer === '') return null;
		const n = Number(answer);
		if (Number.isInteger(n) && n >= 1 && n <= count) return n;
		console.log(`  Type a number from 1 to ${count}, or press Enter.`);
	}
}

// ---- Who is importing ----------------------------------------------------------------------
const [owner] = await database.db
	.select({ userId: userProfile.userId })
	.from(userProfile)
	.where(eq(userProfile.role, 'owner'))
	.orderBy(asc(userProfile.createdAt))
	.limit(1);
if (!owner) {
	console.log(
		'No owner yet. Sign in once as an owner (bun scripts/seed.ts --owner ...), then try again.'
	);
	process.exit(1);
}
const actor: Actor = { role: 'owner', userId: owner.userId, batchIds: [], memberIds: [] };

// ---- Stage the workbook ----------------------------------------------------------------------
const bytes = new Uint8Array(readFileSync(path));
const run = await stageImport(database, actor, {
	fileName: basename(path),
	fingerprint: await fingerprint(bytes),
	workbook: await readWorkbook(bytes)
});
let overview = await importOverview(database.db, actor, run.id);
console.log(`\nRead ${basename(path)}${overview.seenBefore ? ' (the same file as before)' : ''}.`);

// ---- Default batches -----------------------------------------------------------------------
if (!overview.batches.length) {
	console.log('No batches yet. Run bun scripts/seed.ts --studio first.');
	process.exit(1);
}
let { juniorBatchId, seniorBatchId } = overview.run.settings;
if (!juniorBatchId || !seniorBatchId) {
	console.log('\nNew people join these batches unless a receipt names their batch:');
	overview.batches.forEach((b, i) => console.log(`  ${i + 1}. ${b.name}`));
	const choose = (who: string) => {
		for (;;) {
			const n = pick(`Batch for new ${who}: `, overview.batches.length);
			if (n) return overview.batches[n - 1].id;
		}
	};
	juniorBatchId = choose('juniors');
	seniorBatchId = choose('seniors');
	await setImportBatches(database, actor, run.id, { juniorBatchId, seniorBatchId });
}

// ---- Questions -----------------------------------------------------------------------------
// Answering one question can raise another (say, a name answered shows that person's months),
// so ask until none are left or the rest are put off.
const later = new Set<string>();
for (;;) {
	overview = await importOverview(database.db, actor, run.id);
	const open = overview.issues.filter(
		(i) => !i.decided && i.choices.length > 1 && !later.has(i.key)
	);
	if (!open.length) break;
	console.log(`\n${open.length} question(s). Type a number, or press Enter to decide later.`);
	for (const [n, issue] of open.entries()) {
		const options = answers(issue);
		console.log(
			`\n[${n + 1}/${open.length}] ${questionText(issue)}  (${issue.ref.sheet}, row ${issue.ref.row})`
		);
		options.forEach((o, i) => console.log(`  ${i + 1}. ${o.label}`));
		const chosen = pick('> ', options.length);
		if (!chosen) {
			later.add(issue.key);
			continue;
		}
		const { choice, target } = options[chosen - 1];
		await decideImport(database, actor, { key: issue.key, choice, target });
	}
}

// ---- Bring it in -----------------------------------------------------------------------------
await retryImportFailures(database, actor, run.id);
overview = await importOverview(database.db, actor, run.id);
const total = overview.toApply;
let done = 0;
let result;
do {
	result = await applyImport(database, actor, run.id, 25);
	done += result.done;
	console.log(`Brought in ${done} of ${total}`);
} while (result.remaining > 0 && result.done > 0);

overview = await importOverview(database.db, actor, run.id);
const s = overview.summary;
console.log(`
New people:        ${s.newMembers}   (already in the app: ${s.knownMembers})
Paid months:       ${s.monthsImported} of ${s.months}
Receipts:          ${s.receiptsImported} of ${s.receipts}
Expenses:          ${s.expensesImported} of ${s.expenses}
Marked LEFT:       ${s.leavers}`);

const fix = overview.issues.filter((i) => i.choices.length <= 1);
if (fix.length) {
	console.log(`\nLeft out, fix in Excel and run again (${fix.length}):`);
	for (const i of fix) console.log(`  ${i.ref.sheet}, row ${i.ref.row}: ${questionText(i)}`);
}
const waiting = overview.issues.filter((i) => !i.decided && i.choices.length > 1);
if (waiting.length) {
	console.log(
		`\n${waiting.length} question(s) put off: their rows are left out until you run this again.`
	);
}
if (result.failures.length) {
	console.log(`\nCould not bring in (${result.failures.length}):`);
	for (const f of result.failures) console.log(`  ${f.key}: ${f.code}`);
}
if (overview.gone.length) {
	console.log(`\nImported before but not in this file, check by hand (${overview.gone.length}):`);
	for (const key of overview.gone) console.log(`  ${key}`);
}

// ---- Check against Excel -----------------------------------------------------------------
const check = await reconcileImport(database.db, actor, run.id);
const r = (paise: number) => formatRupees(paise).padStart(11);
console.log('\nMonth            Cash: Excel     App   UPI: Excel     App  Expenses: Excel    App');
for (const m of check.months) {
	const same =
		m.excel.cash === m.app.cash && m.excel.upi === m.app.upi && m.excel.expenses === m.app.expenses;
	console.log(
		`${monthLabel(m.month).padEnd(15)}${r(m.excel.cash)}${r(m.app.cash)}${r(m.excel.upi)}${r(m.app.upi)}${r(m.excel.expenses)}${r(m.app.expenses)}  ${same ? 'matches' : 'DIFFERS'}`
	);
}
console.log(
	`\nPaid months: ${check.paidMonths.excel} in Excel, ${check.paidMonths.imported} in the app.`
);
process.exit(0);
