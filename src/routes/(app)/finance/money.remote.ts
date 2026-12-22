import * as v from 'valibot';
import { partyPhone } from '#lib/server/services/parties.ts';
import { error, invalid, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { and, asc, eq } from 'drizzle-orm';
import { database, db } from '#lib/server/db/index.ts';
import { userProfile } from '#lib/server/db/schema.ts';
import { formIssues, guard, guardCall, requireActor, ruleMessage } from '#lib/server/guard.ts';
import { billDocument, receiptDocument } from '#lib/server/services/documents.ts';
import { saveStudioDetails, studioDetails } from '#lib/server/services/studio.ts';
import { authorize } from '#lib/server/services/errors.ts';
import { listTeachers } from '#lib/server/services/teachers.ts';
import {
	addExpenseCategory,
	dueReminders,
	expenseCategories,
	listExpenses,
	lockedMonths,
	lockMonth,
	moneySummary,
	recordExpense,
	recordMoneyMovement,
	reopenMonth,
	reverseExpense,
	saveReminder
} from '#lib/server/services/finance.ts';
import {
	correctPayment,
	findPayers,
	partyOfMember,
	payerSummary,
	payersWithDues,
	recordPayment,
	refundCredit,
	voidPayment
} from '#lib/server/services/payments.ts';
import { expenseReminder, ledgerAccount } from '#lib/server/db/schema.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { rupeesToPaise } from '#lib/domain/pricing.ts';

const uuid = v.pipe(v.string(), v.uuid());
const isoDate = v.pipe(v.string(), v.isoDate());
const party = v.pipe(v.string(), v.regex(/^(family|member):[0-9a-f-]{36}$/));
const month = v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/));

/** Blank means nothing; anything else must be a valid amount. */
function paiseOrZero(text: string | undefined) {
	if (!text?.trim()) return 0;
	return rupeesToPaise(text);
}

function nextMonthStart(m: string) {
	const [y, mo] = m.split('-').map(Number);
	return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`;
}

// ─── Overview ────────────────────────────────────────────────────────────────

export const getMoneyMonth = query(month, async (m) => {
	const actor = requireActor();
	const from = `${m}-01`;
	const to = nextMonthStart(m);
	const today = studioToday();
	const [summary, expenses, reminders, owing, locks] = await guardCall(() =>
		Promise.all([
			moneySummary(db, actor, from, to),
			listExpenses(db, actor, from, to),
			dueReminders(db, actor, today),
			payersWithDues(db, actor, 8),
			lockedMonths(db)
		])
	);
	return {
		month: m,
		today,
		summary,
		expenses,
		reminders,
		owing: owing.payers,
		owingCount: owing.count,
		locked: locks.some((l) => l.month === m)
	};
});

export const setMonthLock = command(
	v.object({ month, locked: v.boolean(), reason: v.optional(v.string(), '') }),
	async ({ month: m, locked, reason }) => {
		const actor = requireActor();
		await guardCall(() =>
			locked ? lockMonth(database, actor, m) : reopenMonth(database, actor, m, reason)
		);
		await getMoneyMonth(m).refresh();
	}
);

// ─── Payers and payments ─────────────────────────────────────────────────────

export const searchPayers = query(v.string(), async (text) => {
	const actor = requireActor();
	if (!text.trim()) {
		const owing = await guardCall(() => payersWithDues(db, actor, 50));
		return owing.payers.map((o) => ({ party: o.party, name: o.name, members: [], due: o.due }));
	}
	const found = await guardCall(() => findPayers(db, actor, text));
	return found.map((f) => ({ ...f, due: null as number | null }));
});

export const getPayer = query(party, async (p) => {
	const actor = requireActor();
	// Staff-only: the payer's phone, for WhatsApp reminders.
	return guardCall(async () => {
		authorize(actor, 'billing.manage');
		const [summary, phone] = await Promise.all([payerSummary(db, actor, p), partyPhone(db, p)]);
		return { ...summary, phone };
	});
});

export const getMemberParty = query(uuid, async (memberId) => {
	const actor = requireActor();
	await guardCall(() => authorize(actor, 'billing.manage'));
	return guardCall(() => partyOfMember(db, memberId));
});

export const savePayment = command(
	v.object({
		opId: uuid,
		party,
		receivedOn: isoDate,
		cash: v.optional(v.string(), ''),
		upi: v.optional(v.string(), ''),
		/** Settle only the chosen bills, instead of the oldest first. */
		choose: v.optional(v.boolean(), false),
		billIds: v.optional(v.array(uuid), []),
		note: v.optional(v.string(), '')
	}),
	async (input) => {
		const actor = requireActor();
		const cashPaise = paiseOrZero(input.cash);
		const upiPaise = paiseOrZero(input.upi);
		if (cashPaise === null || upiPaise === null) error(400, ruleMessage('invalid_amount'));
		if (input.receivedOn > studioToday()) error(400, ruleMessage('future_date'));
		let allocations: { billId: string; amount: number }[] | undefined;
		if (input.choose) {
			if (!input.billIds.length) error(400, ruleMessage('choose_bills'));
			// Settle the chosen bills in the order shown (oldest first), as far as the money goes.
			const { bills } = await guardCall(() => payerSummary(db, actor, input.party));
			let left = cashPaise + upiPaise;
			allocations = [];
			for (const b of bills) {
				if (!input.billIds.includes(b.id) || b.due <= 0 || left <= 0) continue;
				const amount = Math.min(b.due, left);
				allocations.push({ billId: b.id, amount });
				left -= amount;
			}
			// Everything chosen was paid meanwhile: don't quietly turn it all into credit.
			if (!allocations.length) error(400, ruleMessage('bills_already_paid'));
		}
		const saved = await guardCall(() =>
			recordPayment(database, actor, {
				opId: input.opId,
				party: input.party,
				receivedOn: input.receivedOn,
				cashPaise,
				upiPaise,
				allocations,
				note: input.note
			})
		);
		await getPayer(input.party).refresh();
		return { id: saved.id };
	}
);

/** Corrects a recorded payment: the old receipt is cancelled and a right one replaces it. */
export const editPayment = command(
	v.object({
		opId: uuid,
		paymentId: uuid,
		receivedOn: isoDate,
		cash: v.optional(v.string(), ''),
		upi: v.optional(v.string(), ''),
		note: v.optional(v.string(), '')
	}),
	async (input) => {
		const actor = requireActor();
		const cashPaise = paiseOrZero(input.cash);
		const upiPaise = paiseOrZero(input.upi);
		if (cashPaise === null || upiPaise === null) error(400, ruleMessage('invalid_amount'));
		if (input.receivedOn > studioToday()) error(400, ruleMessage('future_date'));
		const saved = await guardCall(() =>
			correctPayment(database, actor, input.paymentId, {
				opId: input.opId,
				receivedOn: input.receivedOn,
				cashPaise,
				upiPaise,
				note: input.note
			})
		);
		await Promise.all([getReceipt(input.paymentId).refresh(), getPayer(saved.party).refresh()]);
		return { id: saved.id };
	}
);

export const getReceipt = query(uuid, async (id) => {
	const actor = requireActor();
	return guardCall(async () => {
		// Families open receipts through the portal; this staff view also carries a phone number.
		authorize(actor, 'billing.manage');
		const receipt = await receiptDocument(db, actor, id);
		return { ...receipt, phone: await partyPhone(db, receipt.party) };
	});
});

export const getBill = query(uuid, async (id) => {
	const actor = requireActor();
	return guardCall(() => {
		authorize(actor, 'billing.manage');
		return billDocument(db, actor, id);
	});
});

export const cancelReceipt = command(
	v.object({ paymentId: uuid, reason: v.string() }),
	async ({ paymentId, reason }) => {
		const actor = requireActor();
		await guardCall(() => voidPayment(database, actor, paymentId, reason));
		const receipt = await guardCall(() => receiptDocument(db, actor, paymentId));
		const phone = await partyPhone(db, receipt.party);
		getReceipt(paymentId).set({ ...receipt, phone });
		await getPayer(receipt.party).refresh();
	}
);

export const giveRefund = command(
	v.object({
		opId: uuid,
		party,
		amount: v.string(),
		method: v.picklist(['cash', 'bank']),
		reason: v.string()
	}),
	async (input) => {
		const actor = requireActor();
		const amountPaise = rupeesToPaise(input.amount);
		if (!amountPaise) error(400, ruleMessage('invalid_amount'));
		await guardCall(() =>
			refundCredit(database, actor, {
				opId: input.opId,
				party: input.party,
				amountPaise,
				method: input.method,
				date: studioToday(),
				reason: input.reason
			})
		);
		await getPayer(input.party).refresh();
	}
);

// ─── Expenses ────────────────────────────────────────────────────────────────

export const getExpenseSetup = query(async () => {
	const actor = requireActor();
	await guardCall(() => authorize(actor, 'billing.manage'));
	const [categories, teachers, reminders] = await Promise.all([
		expenseCategories(db),
		listTeachers(db, actor),
		db
			.select({
				id: expenseReminder.id,
				title: expenseReminder.title,
				amountPaise: expenseReminder.amountPaise,
				dayOfMonth: expenseReminder.dayOfMonth,
				active: expenseReminder.active,
				category: ledgerAccount.code
			})
			.from(expenseReminder)
			.innerJoin(ledgerAccount, eq(ledgerAccount.id, expenseReminder.accountId))
			.orderBy(asc(expenseReminder.dayOfMonth))
	]);
	return { today: studioToday(), categories, teachers, reminders };
});

const expenseSchema = v.object({
	opId: uuid,
	spentOn: isoDate,
	category: v.pipe(v.string(), v.minLength(1)),
	amount: v.string(),
	method: v.picklist(['cash', 'bank']),
	payee: v.optional(v.string(), ''),
	note: v.optional(v.string(), ''),
	reminderId: v.optional(v.string(), ''),
	/** Filled in when this is a teacher's pay. */
	teacherUserId: v.optional(v.string(), ''),
	forMonth: v.optional(v.string(), '')
});

export const addExpense = form(expenseSchema, async (input, issue) => {
	const actor = requireActor();
	const amountPaise = rupeesToPaise(input.amount);
	if (!amountPaise) invalid(issue.amount(ruleMessage('invalid_amount')));
	if (input.spentOn > studioToday()) invalid(issue.spentOn(ruleMessage('future_date')));
	await guard(
		() =>
			recordExpense(database, actor, {
				opId: input.opId,
				spentOn: input.spentOn,
				category: input.category,
				amountPaise,
				method: input.method,
				payee: input.payee,
				note: input.note,
				reminderId: input.reminderId || null,
				teacherUserId: input.teacherUserId || null,
				forMonth: input.forMonth || null
			}),
		formIssues(issue, expenseSchema, { amountPaise: 'amount' })
	);
	redirect(303, `/finance?month=${input.spentOn.slice(0, 7)}`);
});

export const undoExpense = command(
	v.object({ expenseId: uuid, reason: v.string(), month }),
	async ({ expenseId, reason, month: m }) => {
		const actor = requireActor();
		await guardCall(() => reverseExpense(database, actor, expenseId, reason));
		await getMoneyMonth(m).refresh();
	}
);

export const newCategory = command(v.object({ name: v.string() }), async ({ name }) => {
	const actor = requireActor();
	const code = await guardCall(() => addExpenseCategory(database, actor, { nameEn: name }));
	await getExpenseSetup().refresh();
	return code;
});

const reminderSchema = v.object({
	id: v.optional(v.string(), ''),
	title: v.string(),
	category: v.string(),
	amount: v.optional(v.string(), ''),
	dayOfMonth: v.pipe(v.string(), v.toNumber(), v.integer()),
	active: v.optional(v.picklist(['yes', 'no']), 'yes')
});

export const keepReminder = form(reminderSchema, async (input, issue) => {
	const actor = requireActor();
	const amountPaise = input.amount.trim() ? rupeesToPaise(input.amount) : null;
	if (input.amount.trim() && !amountPaise) invalid(issue.amount(ruleMessage('invalid_amount')));
	await guard(
		() =>
			saveReminder(database, actor, {
				id: input.id || undefined,
				title: input.title,
				category: input.category,
				amountPaise,
				dayOfMonth: input.dayOfMonth,
				active: input.active === 'yes'
			}),
		formIssues(issue, reminderSchema, { amountPaise: 'amount' })
	);
	redirect(303, '/more/reminders');
});

// ─── Owner money ─────────────────────────────────────────────────────────────

export const getMovementSetup = query(async () => {
	const actor = requireActor();
	await guardCall(() => authorize(actor, 'billing.manage'));
	const owners = await db
		.select({ userId: userProfile.userId, name: userProfile.displayName })
		.from(userProfile)
		.where(and(eq(userProfile.role, 'owner'), eq(userProfile.active, true)))
		.orderBy(asc(userProfile.displayName));
	return { today: studioToday(), owners, me: actor.userId };
});

const movementSchema = v.object({
	opId: uuid,
	kind: v.picklist(['investment', 'withdrawal', 'deposit', 'cash_withdrawal', 'opening']),
	date: isoDate,
	amount: v.string(),
	method: v.optional(v.picklist(['cash', 'bank']), 'cash'),
	ownerUserId: v.optional(v.string(), ''),
	note: v.optional(v.string(), '')
});

export const addMovement = form(movementSchema, async (input, issue) => {
	const actor = requireActor();
	const amountPaise = rupeesToPaise(input.amount);
	if (!amountPaise) invalid(issue.amount(ruleMessage('invalid_amount')));
	if (input.date > studioToday()) invalid(issue.date(ruleMessage('future_date')));
	await guard(
		() =>
			recordMoneyMovement(database, actor, {
				opId: input.opId,
				kind: input.kind,
				date: input.date,
				amountPaise,
				method: input.method,
				ownerUserId: input.ownerUserId || undefined,
				note: input.note
			}),
		formIssues(issue, movementSchema, { amountPaise: 'amount' })
	);
	redirect(303, `/finance?month=${input.date.slice(0, 7)}`);
});

// ─── Studio details ──────────────────────────────────────────────────────────

export const getStudio = query(async () => {
	const actor = requireActor();
	await guardCall(() => authorize(actor, 'billing.manage'));
	return studioDetails(db);
});

const studioSchema = v.object({
	name: v.string(),
	address: v.optional(v.string(), ''),
	phone: v.optional(v.string(), ''),
	upiId: v.optional(v.string(), ''),
	upiName: v.optional(v.string(), '')
});

export const saveStudio = form(studioSchema, async (input, issue) => {
	const actor = requireActor();
	if (!input.name.trim()) invalid(issue.name(ruleMessage('name_required')));
	await guard(() => saveStudioDetails(database, actor, input), formIssues(issue, studioSchema));
	redirect(303, '/more/studio');
});
