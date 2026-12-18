<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/app/PageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Item from '#lib/components/ui/item/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { studioToday, STUDIO_TIME_ZONE } from '#lib/domain/calendar.ts';
	import { formatRupees } from '#lib/domain/pricing.ts';
	import { addDays, formatDate, formatTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getActivity, getPeople } from './activity.remote';

	const areas = {
		members: m.activity_members,
		money: m.activity_money,
		attendance: m.activity_attendance,
		schedule: m.activity_schedule,
		access: m.activity_access,
		settings: m.activity_settings
	};
	const descriptions = new Map(
		Object.entries({
			'member.register': m.activity_member_register,
			'member.update': m.activity_member_update,
			'member.active': m.activity_member_active,
			'member.inactive': m.activity_member_inactive,
			'membership.create': m.activity_membership_create,
			'membership.default': m.activity_membership_default,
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
			'session.close': m.activity_session_close,
			'batch.create': m.activity_batch_create,
			'batch.update': m.activity_batch_update,
			'batch.schedule': m.activity_batch_schedule,
			'calendar.add': m.activity_calendar_add,
			'calendar.remove': m.activity_calendar_remove,
			'access.invite': m.activity_access_invite,
			'access.revoke_invite': m.activity_access_revoke_invite,
			'access.claim': m.activity_access_claim,
			'access.grant': m.activity_access_grant,
			'access.ungrant': m.activity_access_ungrant,
			'access.enable': m.activity_access_enable,
			'access.disable': m.activity_access_disable,
			'settings.update': m.activity_settings_update,
			'studio.update': m.activity_studio_update,
			'announcement.add': m.activity_announcement_add,
			'announcement.remove': m.activity_announcement_remove,
			'import.stage': m.activity_import_stage
		})
	);
	const people = $derived(await getPeople());
	const who = $derived(people.find((p) => p.userId === page.url.searchParams.get('who'))?.userId);
	const area = $derived(
		(Object.keys(areas) as (keyof typeof areas)[]).find(
			(key) => key === page.url.searchParams.get('area')
		)
	);
	const filters = $derived({ who, area });
	const first = $derived(await getActivity(filters));
	let log = $derived(first);
	let loading = $state(false);
	let failed = $state(false);

	function filter(key: string, value: string) {
		const url = new URL(page.url.href);
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
		failed = false;
		void goto(url, { replaceState: true, reset: false });
	}

	async function older() {
		const previous = log;
		if (!previous.next || loading) return;
		loading = true;
		failed = false;
		try {
			const more = await getActivity({ ...filters, before: previous.next });
			if (previous === log) log = { rows: [...previous.rows, ...more.rows], next: more.next };
		} catch {
			failed = previous === log;
		} finally {
			loading = false;
		}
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

<PageHeader title={m.activity_title()} back="/more" />
<div class="flex flex-col gap-4">
	<NativeSelect.Root
		aria-label={m.activity_who()}
		class="w-full"
		value={who ?? ''}
		onchange={(event: Event & { currentTarget: HTMLSelectElement }) =>
			filter('who', event.currentTarget.value)}
	>
		<NativeSelect.Option value="">{m.activity_everyone()}</NativeSelect.Option>
		{#each people as person (person.userId)}
			<NativeSelect.Option value={person.userId}>{person.name}</NativeSelect.Option>
		{/each}
	</NativeSelect.Root>
	<ToggleGroup.Root
		aria-label={m.activity_area()}
		type="single"
		variant="outline"
		spacing={2}
		class="flex-wrap"
		value={area ?? 'all'}
		onValueChange={(value: string) => filter('area', value === 'all' ? '' : value)}
	>
		<ToggleGroup.Item value="all">{m.activity_all()}</ToggleGroup.Item>
		{#each Object.entries(areas) as [key, label] (key)}
			<ToggleGroup.Item value={key}>{label()}</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>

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
								{row.who?.name || m.activity_system()} · {formatTime(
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
	{#if failed}<Alert.Root class="mb-3" variant="destructive">
			<Alert.Description class="text-base">{m.something_wrong()}</Alert.Description>
		</Alert.Root>{/if}
	{#if log.next}<Button variant="outline" disabled={loading} onclick={older}>
			{m.activity_older()}
		</Button>{/if}
</div>
