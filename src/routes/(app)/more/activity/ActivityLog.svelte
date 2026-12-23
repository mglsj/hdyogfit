<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import { studioToday, STUDIO_TIME_ZONE } from '#lib/domain/calendar.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { addDays, formatDate, formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getActivity, getPeople } from './activity.remote';
	import type { Area } from './areas.ts';

	/** The log itself, for one person and area at a time. */
	let { requestedPerson, area }: { requestedPerson: string | null; area: Area | undefined } =
		$props();

	const descriptions = new Map(
		Object.entries({
			'member.register': m.activity_member_register,
			'member.update': m.activity_member_update,
			'member.active': m.activity_member_active,
			'member.inactive': m.activity_member_inactive,
			'membership.create': m.activity_membership_create,
			'membership.default': m.activity_membership_default,
			'membership.change': m.activity_membership_change,
			'membership.end': m.activity_membership_end,
			'membership.reopen': m.activity_membership_reopen,
			'renewal.renew_from_expiry': m.activity_renewal_renew_from_expiry,
			'renewal.restart': m.activity_renewal_restart,
			'renewal.charge_once': m.activity_renewal_charge_once,
			'renewal.waive': m.activity_renewal_waive,
			'family.rename': m.activity_family_rename,
			'family.create': m.activity_family_create,
			'family.add': m.activity_family_add,
			'family.remove': m.activity_family_remove,
			'party.move': m.activity_party_move,
			'payment.record': m.activity_payment_record,
			'payment.correct': m.activity_payment_correct,
			'payment.void': m.activity_payment_void,
			'credit.refund': m.activity_credit_refund,
			'expense.record': m.activity_expense_record,
			'expense.reverse': m.activity_expense_reverse,
			'expense_category.add': m.activity_expense_category_add,
			'reminder.save': m.activity_reminder_save,
			'money.investment': m.activity_money_investment,
			'money.withdrawal': m.activity_money_withdrawal,
			'money.deposit': m.activity_money_deposit,
			'money.cash_withdrawal': m.activity_money_cash_withdrawal,
			'money.opening': m.activity_money_opening,
			'month.lock': m.activity_month_lock,
			'month.reopen': m.activity_month_reopen,
			'package.price': m.activity_package_price,
			'attendance.mark': m.activity_attendance_mark,
			'attendance.correct': m.activity_attendance_correct,
			'attendance.review.apply': m.activity_attendance_review_apply,
			'attendance.review.dismiss': m.activity_attendance_review_dismiss,
			'teacher.attendance': m.activity_teacher_attendance,
			'session.close': m.activity_session_close,
			'batch.create': m.activity_batch_create,
			'batch.update': m.activity_batch_update,
			'batch.schedule': m.activity_batch_schedule,
			'calendar.add': m.activity_calendar_add,
			'calendar.move': m.activity_calendar_move,
			'calendar.remove': m.activity_calendar_remove,
			'access.invite': m.activity_access_invite,
			'access.revoke_invite': m.activity_access_revoke_invite,
			'access.claim': m.activity_access_claim,
			'access.member_login': m.activity_access_member_login,
			'access.grant': m.activity_access_grant,
			'access.ungrant': m.activity_access_ungrant,
			'access.enable': m.activity_access_enable,
			'access.promote': m.activity_access_promote,
			'access.disable': m.activity_access_disable,
			'access.remove_owner': m.activity_access_remove_owner,
			'access.superadmin_add': m.activity_access_superadmin_add,
			'access.superadmin_remove': m.activity_access_superadmin_remove,
			'key.create': m.activity_key_create,
			'key.on': m.activity_key_on,
			'key.off': m.activity_key_off,
			'key.remove': m.activity_key_remove,
			'database.change': m.activity_database_change,
			'database.try': m.activity_database_try,
			'settings.update': m.activity_settings_update,
			'studio.update': m.activity_studio_update,
			'announcement.add': m.activity_announcement_add,
			'announcement.remove': m.activity_announcement_remove,
			'import.stage': m.activity_import_stage
		})
	);
	const peopleQuery = getPeople();
	// Only an explicit person filter needs validating before the log can start.
	const who = $derived(
		requestedPerson
			? (await peopleQuery).find((p) => p.userId === requestedPerson)?.userId
			: undefined
	);
	const filters = $derived({ who, area });
	const first = $derived(await getActivity(filters));
	type ActivityPage = Awaited<ReturnType<typeof getActivity>>;
	let cursor = $state.raw<{ first: ActivityPage; previous: ActivityPage; before: string } | null>(
		null
	);
	// A change of filters replaces the whole log when the new first page arrives.
	const request = $derived(cursor?.first === first ? cursor : null);
	const nextPage = $derived(request && getActivity({ ...filters, before: request.before }));
	const extra = $derived(nextPage ? await nextPage.catch(() => null) : undefined);
	const log = $derived(
		request && extra
			? { rows: [...request.previous.rows, ...extra.rows], next: extra.next }
			: (request?.previous ?? first)
	);

	function older() {
		if (extra === null && nextPage) void nextPage.refresh().catch(() => {});
		else if (log.next) cursor = { first, previous: log, before: log.next };
	}

	const clock = new Intl.DateTimeFormat('en-GB', {
		timeZone: STUDIO_TIME_ZONE,
		hour: '2-digit',
		minute: '2-digit'
	});
	const today = studioToday();
	function heading(day: string) {
		return day === today
			? m.activity_today()
			: day === addDays(today, -1)
				? m.activity_yesterday()
				: formatDate(day);
	}
	function target(value: string | null) {
		return value?.replace(/\b\d{4}-\d\d-\d\d$/, (date) => formatDate(date));
	}
	const days = $derived(
		Object.entries(Object.groupBy(log.rows, (row) => studioToday(new Date(row.at))))
	);
</script>

{#each days as [day, rows] (day)}
	<section class="flex flex-col gap-2">
		<h2 class="font-semibold">{heading(day)}</h2>
		<Item.Group>
			{#each rows ?? [] as row (row.id)}
				{@const details = [
					target(row.target),
					row.amountPaise !== null ? formatRupees(row.amountPaise) : null,
					row.present !== null
						? m.activity_counts({ present: row.present, absent: row.absent ?? 0 })
						: null,
					row.reason
				]
					.filter(Boolean)
					.join(' · ')}
				{#snippet content()}
					<Item.Content class="min-w-0 wrap-anywhere">
						<Item.Title>{(descriptions.get(row.action) ?? m.activity_unknown)()}</Item.Title>
						{#if details}<Item.Description class="line-clamp-none">
								{details}
							</Item.Description>{/if}
						<Item.Description class="line-clamp-none">
							{row.via
								? m.activity_via({ name: row.who?.name ?? '', key: row.via })
								: row.who?.name || m.activity_system()} · {formatTime(
								clock.format(new Date(row.at))
							)}
						</Item.Description>
					</Item.Content>
				{/snippet}
				<Item.Root variant="outline" size="sm">
					{#snippet child({ props })}
						{#if row.href}<div role="listitem">
								<a {...props} href={row.href}>{@render content()}</a>
							</div>
						{:else}<div {...props} role="listitem">{@render content()}</div>{/if}
					{/snippet}
				</Item.Root>
			{/each}
		</Item.Group>
	</section>
{:else}
	<Empty.Root>
		<Empty.Header><Empty.Title>{m.activity_empty()}</Empty.Title></Empty.Header>
	</Empty.Root>
{/each}
{#if extra === null}<Alert.Root class="mb-3" variant="destructive">
		<Alert.Description class="text-base">{m.something_wrong()}</Alert.Description>
	</Alert.Root>{/if}
{#if log.next}<Button variant="outline" disabled={$effect.pending() > 0} onclick={older}>
		{m.activity_older()}
	</Button>{/if}
