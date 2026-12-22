import { asc, eq, inArray, or } from 'drizzle-orm';
import type { Db } from '../db/client';
import { family, member } from '../db/schema';
import { contactPhone } from './contacts';
import type { Party } from './ledger';

export type PartyLabel = { name: string; members: { id: string; fullName: string }[] };

/** Names for many payers in two queries: a family's name and people, or a member's name. */
export async function partyLabels(db: Db, parties: Party[]): Promise<Map<Party, PartyLabel>> {
	const familyIds = parties.filter((p) => p.startsWith('family:')).map((p) => p.slice(7));
	const memberIds = parties.filter((p) => p.startsWith('member:')).map((p) => p.slice(7));
	const wanted = [
		...(familyIds.length ? [inArray(member.familyId, familyIds)] : []),
		...(memberIds.length ? [inArray(member.id, memberIds)] : [])
	];
	const [families, people] = await Promise.all([
		familyIds.length
			? db
					.select({ id: family.id, name: family.name })
					.from(family)
					.where(inArray(family.id, familyIds))
			: [],
		wanted.length
			? db
					.select({ id: member.id, fullName: member.fullName, familyId: member.familyId })
					.from(member)
					.where(or(...wanted))
					.orderBy(asc(member.fullName))
			: []
	]);

	const labels = new Map<Party, PartyLabel>();
	for (const party of parties) {
		const id = party.slice(7);
		if (party.startsWith('family:')) {
			const found = families.find((f) => f.id === id);
			labels.set(party, {
				name: found ? `${found.name} family` : party,
				members: people
					.filter((p) => p.familyId === id)
					.map((p) => ({ id: p.id, fullName: p.fullName }))
			});
		} else {
			const found = people.find((p) => p.id === id);
			labels.set(party, {
				name: found?.fullName ?? party,
				members: found ? [{ id: found.id, fullName: found.fullName }] : []
			});
		}
	}
	return labels;
}

/** A payer's name for documents: the family name, or the member's name. */
export async function partyLabel(db: Db, party: Party): Promise<PartyLabel> {
	return (await partyLabels(db, [party])).get(party)!;
}

/** Use the same name order as the payer page, preferring an adult. */
export async function partyPhone(db: Db, party: Party) {
	const id = party.slice(7);
	const people = await db
		.select({ phone: contactPhone, category: member.category })
		.from(member)
		.where(eq(party.startsWith('family:') ? member.familyId : member.id, id))
		.orderBy(asc(member.fullName));
	const reachable = people.filter((person) => person.phone);
	return (reachable.find((person) => person.category === 'senior') ?? reachable[0])?.phone ?? null;
}
