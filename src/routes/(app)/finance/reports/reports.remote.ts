import * as v from 'valibot';
import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import { authorize } from '#lib/server/services/errors.ts';
import { expenseCategories } from '#lib/server/services/finance.ts';
import { listPackages } from '#lib/server/services/packages.ts';
import {
	annualMatrix,
	attendanceRegister,
	capitalRegister,
	dayBook,
	duesRegister,
	expenseRegister,
	membershipRegister,
	monthlyLedger,
	paymentsRegister
} from '#lib/server/services/reports.ts';
import { listBatches } from '#lib/server/services/schedule.ts';
import { studioToday } from '#lib/domain/calendar.ts';

const fy = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}$/));
const isoDate = v.pipe(v.string(), v.isoDate());
const optional = <T extends v.GenericSchema>(schema: T) =>
	v.optional(v.union([v.literal(''), schema]));

const REPORT_KINDS = [
	'payments',
	'expenses',
	'daybook',
	'ledger',
	'capital',
	'dues',
	'attendance',
	'plans'
] as const;

const filters = v.object({
	kind: v.picklist(REPORT_KINDS),
	fy,
	from: optional(isoDate),
	to: optional(isoDate),
	batchId: optional(v.pipe(v.string(), v.uuid())),
	category: optional(v.picklist(['junior', 'senior'])),
	packageId: optional(v.string()),
	method: optional(v.picklist(['cash', 'upi', 'bank'])),
	expenseKind: optional(v.string())
});

/** The batches, packages and expense kinds the report filters offer. */
export const getReportOptions = query(async () => {
	const actor = requireActor();
	authorize(actor, 'billing.manage');
	const [batches, packages, kinds] = await Promise.all([
		listBatches(db),
		listPackages(db, studioToday()),
		expenseCategories(db)
	]);
	return {
		today: studioToday(),
		batches: batches.map((b) => ({ id: b.id, name: b.name })),
		packages: packages.map((p) => ({ id: p.id, nameEn: p.nameEn, nameHi: p.nameHi })),
		expenseKinds: kinds.map((k) => ({ code: k.code, nameEn: k.nameEn, nameHi: k.nameHi }))
	};
});

export const getMatrix = query(
	v.object({
		fy,
		category: optional(v.picklist(['junior', 'senior'])),
		batchId: optional(v.pipe(v.string(), v.uuid())),
		packageId: optional(v.string())
	}),
	(input) =>
		guardCall(() =>
			annualMatrix(db, requireActor(), {
				fy: input.fy,
				category: input.category || undefined,
				batchId: input.batchId || undefined,
				packageId: input.packageId || undefined
			})
		)
);

/** One register, filtered. Dates default to the whole financial year. */
export const getReport = query(filters, (input) =>
	guardCall(async () => {
		const actor = requireActor();
		const start = Number(input.fy.slice(0, 4));
		const f = {
			from: input.from || `${start}-04-01`,
			to: input.to || `${start + 1}-03-31`,
			batchId: input.batchId || undefined,
			category: input.category || undefined,
			packageId: input.packageId || undefined,
			method: input.method || undefined
		};
		switch (input.kind) {
			case 'payments':
				return { kind: input.kind, rows: await paymentsRegister(db, actor, f) };
			case 'expenses':
				return {
					kind: input.kind,
					rows: await expenseRegister(db, actor, {
						...f,
						expenseKind: input.expenseKind || undefined
					})
				};
			case 'daybook':
				return { kind: input.kind, ...(await dayBook(db, actor, f)) };
			case 'ledger':
				return { kind: input.kind, rows: await monthlyLedger(db, actor, input.fy) };
			case 'capital':
				return { kind: input.kind, rows: await capitalRegister(db, actor, f) };
			case 'dues':
				return { kind: input.kind, rows: await duesRegister(db, actor) };
			case 'attendance':
				return { kind: input.kind, rows: await attendanceRegister(db, actor, f) };
			case 'plans':
				return { kind: input.kind, rows: await membershipRegister(db, actor, f) };
		}
	})
);
