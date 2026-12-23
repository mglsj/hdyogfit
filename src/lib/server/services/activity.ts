import { sql } from 'drizzle-orm';
import type { Actor } from '#lib/domain/permissions.ts';
import type { Db } from '../db/client';
import { userProfile } from '../db/schema';
import { authorize } from './errors';
import { partyLabels } from './parties';

const actions = {
	members: [
		'member.register',
		'member.update',
		'member.active',
		'member.inactive',
		'membership.create',
		'membership.default',
		'membership.change',
		'membership.end',
		'membership.reopen',
		'renewal.renew_from_expiry',
		'renewal.restart',
		'renewal.charge_once',
		'renewal.waive',
		'family.rename',
		'family.create',
		'family.add',
		'family.remove'
	],
	money: [
		'party.move',
		'payment.record',
		'payment.void',
		'payment.correct',
		'credit.refund',
		'expense.record',
		'expense.reverse',
		'expense_category.add',
		'reminder.save',
		'money.investment',
		'money.withdrawal',
		'money.deposit',
		'money.cash_withdrawal',
		'money.opening',
		'month.lock',
		'month.reopen',
		'package.price'
	],
	attendance: [
		'attendance.mark',
		'attendance.correct',
		'attendance.review.apply',
		'attendance.review.dismiss',
		'teacher.attendance',
		'session.close'
	],
	schedule: [
		'batch.create',
		'batch.update',
		'batch.schedule',
		'calendar.add',
		'calendar.move',
		'calendar.remove'
	],
	access: [
		'access.invite',
		'access.revoke_invite',
		'access.claim',
		'access.member_login',
		'access.grant',
		'access.ungrant',
		'access.enable',
		'access.promote',
		'access.disable',
		'access.remove_owner',
		'access.superadmin_add',
		'access.superadmin_remove',
		'key.create',
		'key.on',
		'key.off',
		'key.remove'
	],
	settings: [
		'settings.update',
		'studio.update',
		'announcement.add',
		'announcement.remove',
		'import.stage',
		'database.change',
		'database.try'
	]
} as const;
type Area = keyof typeof actions;
type Filters = { before?: string; who?: string; area?: Area; limit?: number };

export async function activityPeople(db: Db, actor: Actor) {
	authorize(actor, 'activity.view');
	return db
		.select({ userId: userProfile.userId, name: userProfile.displayName })
		.from(userProfile)
		.where(
			sql`${userProfile.userId} in (select actor_user_id from audit_event union select submitted_by from attendance_op)`
		)
		.orderBy(userProfile.displayName, userProfile.userId);
}

type EventRow = {
	id: string;
	at: string;
	user_id: string | null;
	name: string | null;
	action: string;
	area: Area | null;
	entity: string;
	entity_id: string;
	reason: string | null;
	via: string | null;
	present: number | null;
	absent: number | null;
	amount: number | null;
	label: string | null;
	party: string | null;
	member_id: string | null;
	batch_id: string | null;
	day: string | null;
};

function link(row: EventRow) {
	const id = encodeURIComponent(row.entity_id);
	switch (row.entity) {
		case 'member':
		case 'attendance':
			return '/members/' + id;
		case 'membership':
			return row.member_id ? '/members/' + row.member_id : null;
		case 'family':
			return '/families/' + id;
		case 'batch':
			return '/more/batches/' + id;
		case 'class_session':
			return row.batch_id ? '/more/batches/' + row.batch_id : null;
		case 'calendar_exception':
			return '/more/calendar';
		case 'payment':
			return '/finance/receipts/' + id;
		case 'bill':
			return '/finance/bills/' + id;
		case 'package':
			return '/finance/packages/' + id;
		case 'user':
			return row.action === 'settings.update' ? null : '/more/access/' + id;
		case 'invitation':
			return '/more/access';
		case 'announcement':
			return '/more/notices';
		case 'studio_setting':
			return '/more/studio';
		case 'period_lock':
			return '/finance?month=' + id;
		default:
			return row.party ? '/finance/payer/' + encodeURIComponent(row.party) : null;
	}
}

// PostgreSQL timestamps have six fractional digits. Keep them all, and use
// extra ISO fractional digits for the number already shown at a tied instant.
function cursor(before?: string) {
	const match = before?.match(/^(.+\.\d{6})(\d+)Z$/);
	return match ? { time: match[1] + 'Z', skip: Number(match[2]) } : { time: before, skip: 0 };
}

export async function listActivity(db: Db, actor: Actor, filters: Filters = {}) {
	authorize(actor, 'activity.view');
	const limit = Math.max(1, Math.min(100, Math.trunc(filters.limit ?? 50)));
	const { time, skip } = cursor(filters.before);
	const categories = sql.join(
		Object.entries(actions).map(
			([area, names]) =>
				sql`when action in (${sql.join(
					names.map((n) => sql`${n}`),
					sql`,`
				)}) then ${area}::text`
		),
		sql` `
	);

	// Group before applying the cursor so older marks can't bring a class back.
	// Only join related records for the requested page. Entity IDs can be free text.
	const result = (await db.execute<EventRow>(sql`
with events as (
 select id::text,created_at as stamp,actor_user_id as user_id,action,entity,entity_id,reason,data,via,
 null::int as present,null::int as absent from audit_event
 union all
 select concat('marks:',session_id,':',submitted_by),max(created_at),submitted_by,
 'attendance.mark','class_session',session_id::text,null,null,null,
 count(*) filter(where intended='present')::int,count(*) filter(where intended='absent')::int
 from attendance_op where result='applied' group by submitted_by,session_id
), classified as (
 select *,case ${categories} end as area from events
 where true
 ${filters.who ? sql`and user_id=${filters.who}` : sql``}
 ${time ? sql`and stamp ${skip ? sql`<=` : sql`<`} ${time}::timestamptz` : sql``}
), page as (
 select *,case when entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then entity_id::uuid end as ref from classified
 ${filters.area ? sql`where coalesce(area,'settings')=${filters.area}` : sql``}
 order by stamp desc,id desc limit ${limit + 1} offset ${skip}
)
select e.id,to_char(e.stamp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
 e.user_id,u.display_name as name,e.action,e.area,e.entity,e.entity_id,e.present,e.absent,
 coalesce(e.reason,e.data->>'reason') as reason,e.via,
 coalesce(p.total_paise,x.amount_paise,case when jsonb_typeof(e.data->'amount')='number' then (e.data->>'amount')::numeric
 when jsonb_typeof(e.data->'total')='number' then (e.data->>'total')::numeric end) as amount,
 coalesce(p.party,bill.party,e.data->>'party') as party,
 coalesce(m.full_name,plan.names,f.name,b.name,pkg.name_en,i.display_name,target.display_name,
 account.name_en,e.data->>'title',e.data->>'email',case when e.entity='api_key' then e.data->>'name' end,case when e.entity='period_lock' then e.entity_id end) as label,
 plan.member_id,b.id as batch_id,coalesce(s.date::text,e.data->>'date') as day
from page e
left join user_profile u on u.user_id=e.user_id
left join member m on e.entity in ('member','attendance') and m.id=e.ref
left join lateral (
 select string_agg(person.full_name,', ' order by person.full_name) as names,min(person.id::text) as member_id
 from membership_member mm join member person on person.id=mm.member_id
 where e.entity='membership' and mm.membership_id=e.ref
) plan on true
left join family f on e.entity='family' and f.id=e.ref
left join class_session s on e.entity='class_session' and s.id=e.ref
left join batch b on b.id::text=case e.entity when 'batch' then e.entity_id when 'class_session' then s.batch_id::text when 'calendar_exception' then e.data->>'batchId' end
left join package pkg on e.entity='package' and pkg.id=e.entity_id
left join invitation i on e.entity='invitation' and i.id=e.ref
left join user_profile target on e.entity='user' and target.user_id=e.ref
left join payment p on e.entity='payment' and p.id=e.ref
left join bill on e.entity='bill' and bill.id=e.ref
left join expense x on e.entity='expense' and x.id=e.ref
left join ledger_account account on account.id=x.account_id or (e.entity='ledger_account' and account.code=e.entity_id)
order by e.stamp desc,e.id desc
`)) as { rows: EventRow[] };
	const page = result.rows.slice(0, limit);
	const labels = await partyLabels(
		db,
		page.flatMap((r) => (r.area && r.party ? [r.party] : []))
	);
	const rows = page.map((r) => {
		const label = r.party ? labels.get(r.party)?.name : r.label;
		return {
			id: r.id,
			at: r.at,
			who: r.user_id ? { userId: r.user_id, name: r.name ?? '' } : null,
			area: r.area ?? 'settings',
			action: r.action,
			target: r.area ? [label, r.day].filter(Boolean).join(' · ') || null : null,
			amountPaise: r.amount === null ? null : Number(r.amount),
			reason: r.reason,
			/** The API key's name, when Claude did it for them. */
			via: r.via,
			href: r.area ? link(r) : null,
			present: r.present,
			absent: r.absent
		};
	});
	let next: string | null = null;
	if (result.rows.length > limit) {
		const last = page[limit - 1].at;
		next = last;
		if (result.rows[limit].at === last) {
			const seen = page.filter((r) => r.at === last).length + (time === last ? skip : 0);
			next = last.slice(0, -1) + String(seen).padStart(3, '0') + 'Z';
		}
	}
	return { rows, next };
}
