import type { openRoster } from '#lib/server/services/attendance.ts';
import type { MarkOutcome, QueuedMark } from './queue';

export type Roster = Awaited<ReturnType<typeof openRoster>>;
type Entry = Roster['entries'][number];

export function applyOutcomes(
	sessionId: string,
	entries: Entry[],
	marks: QueuedMark[],
	outcomes: MarkOutcome[]
) {
	const sent = new Map(marks.filter((q) => q.sessionId === sessionId).map((q) => [q.opId, q]));
	const byMember = new Map(entries.map((e) => [e.memberId, e]));
	let refresh = false;
	for (const answer of outcomes) {
		const mark = sent.get(answer.opId);
		if (!mark || answer.result === 'failed') continue;
		const { status, version } = answer;
		const conflict = answer.result === 'review' || answer.result === 'rejected';
		const entry = byMember.get(mark.memberId);
		if (conflict || !entry) refresh = true;
		if (entry) {
			if (entry.version > version) continue;
			// A conflict can refer to attendance in another class.
			const here = status !== null && (conflict ? entry.here : true);
			byMember.set(mark.memberId, {
				...entry,
				status,
				version,
				here,
				elsewhere: here ? null : entry.elsewhere
			});
		} else if (!conflict && status === 'present' && mark.fullName && mark.category) {
			byMember.set(mark.memberId, {
				memberId: mark.memberId,
				fullName: mark.fullName,
				category: mark.category,
				visitor: true,
				here: true,
				status,
				version,
				elsewhere: null,
				renewal: null
			});
		}
	}
	return { entries: [...byMember.values()], refresh };
}
