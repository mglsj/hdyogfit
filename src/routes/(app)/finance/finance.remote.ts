import * as v from 'valibot';
import { error, invalid, redirect } from '@sveltejs/kit';
import { form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guard, requireActor, ruleMessage } from '#lib/server/guard.ts';
import { listPackages, setPackagePrice } from '#lib/server/services/packages.ts';
import { authorize } from '#lib/server/services/errors.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { rupeesToPaise } from '#lib/domain/pricing.ts';

export const getPackages = query(async () => {
	const actor = requireActor();
	await guard(() => authorize(actor, 'packages.manage'));
	const today = studioToday();
	return { today, packages: await listPackages(db, today) };
});

export const getPackage = query(v.string(), async (id) => {
	const { today, packages } = await getPackages();
	const found = packages.find((p) => p.id === id);
	if (!found) error(404);
	return { today, pkg: found };
});

export const changePrice = form(
	v.object({
		packageId: v.string(),
		effectiveFrom: v.pipe(v.string(), v.isoDate()),
		perClass: v.string(),
		monthly: v.string(),
		reason: v.optional(v.string(), '')
	}),
	async ({ packageId, effectiveFrom, perClass, monthly, reason }, issue) => {
		const actor = requireActor();
		const perClassPaise = rupeesToPaise(perClass);
		const monthlyPaise = rupeesToPaise(monthly);
		if (perClassPaise === null) invalid(issue.perClass(ruleMessage('invalid_amount')));
		if (monthlyPaise === null) invalid(issue.monthly(ruleMessage('invalid_amount')));
		await guard(
			() =>
				setPackagePrice(
					database,
					actor,
					{ packageId, effectiveFrom, perClassPaise, monthlyPaise, reason },
					studioToday()
				),
			issue
		);
		redirect(303, '/finance/packages');
	}
);
