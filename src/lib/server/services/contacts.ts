import { sql } from 'drizzle-orm';

/**
 * The number to call or message about a member: their own, or for a kid the first guardian's
 * who has one. For use in a query on `member`.
 * (Spelled out as text: Drizzle leaves the table name off columns in a one-table select.)
 */
export const contactPhone = sql<string | null>`coalesce(member.phone, (
	select coalesce(adult.phone, g.phone)
	from member_guardian g
	left join member adult on adult.id = g.guardian_member_id
	where member.category = 'junior' and g.member_id = member.id
		and coalesce(adult.phone, g.phone) is not null
	order by g.position
	limit 1
))`;

/** Whether a member can be reached on a number containing `digits`: for a kid, any guardian's. */
export const hasPhoneLike = (digits: string) => sql`(
	member.phone like ${`%${digits}%`}
	or (member.category = 'junior' and exists (
		select 1
		from member_guardian g
		left join member adult on adult.id = g.guardian_member_id
		where g.member_id = member.id and coalesce(adult.phone, g.phone) like ${`%${digits}%`}
	))
)`;

/** Whether signing in with `email` shows this member: it is theirs, or for a kid a guardian's. */
export const reachedBy = (email: string | ReturnType<typeof sql>) => sql`(
	lower(member.email) = lower(${email})
	or (member.category = 'junior' and exists (
		select 1
		from member_guardian g
		left join member adult on adult.id = g.guardian_member_id
		where g.member_id = member.id and lower(coalesce(adult.email, g.email)) = lower(${email})
	))
)`;
