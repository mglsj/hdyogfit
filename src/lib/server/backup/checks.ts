import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { bill, journal, journalLine, membership, payment } from '../db/schema';
import { summaryOf } from '../services/payments';

export async function checks(db: Db) {
	const invalid = await db
		.select({ id: journal.id })
		.from(journal)
		.leftJoin(journalLine, eq(journalLine.journalId, journal.id))
		.groupBy(journal.id)
		.having(
			sql`count(${journalLine.id}) < 2 or sum(${journalLine.debitPaise}) <> sum(${journalLine.creditPaise})`
		)
		.limit(1);
	const parties = await db
		.select({ party: bill.party })
		.from(bill)
		.union(db.select({ party: payment.party }).from(payment))
		.union(db.select({ party: membership.party }).from(membership));
	const payers = [];
	for (const party of parties.map((row) => row.party).sort()) {
		const { due, credit } = await summaryOf(db, party);
		payers.push({ party, due, credit });
	}
	return { journalsBalanced: invalid.length === 0, payers };
}

export type Checks = Awaited<ReturnType<typeof checks>>;

export function verifyChecks(expected: Checks, actual: Checks) {
	if (expected.journalsBalanced !== true || !actual.journalsBalanced)
		throw Error('Unbalanced journals');
	if (
		expected.payers.length !== actual.payers.length ||
		actual.payers.some(({ party, due, credit }, i) => {
			const saved = expected.payers[i];
			return saved.party !== party || saved.due !== due || saved.credit !== credit;
		})
	)
		throw Error('Payer due or credit mismatch');
}
