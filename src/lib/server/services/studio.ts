import type { Database, Db } from '../db/client';
import { studioSetting } from '../db/schema';
import type { Actor } from '#lib/domain/permissions.ts';
import { audit } from './audit';
import { authorize, RuleError } from './errors';

export const STUDIO_FIELDS = ['name', 'address', 'phone', 'upiId', 'upiName'] as const;
export type StudioDetails = Record<(typeof STUDIO_FIELDS)[number], string>;

const DEFAULTS: StudioDetails = {
	name: 'Heeradhan YogFit',
	address: '',
	phone: '',
	upiId: '',
	upiName: 'Heeradhan YogFit'
};

/** Studio details printed on bills and receipts. */
export async function studioDetails(db: Db): Promise<StudioDetails> {
	const rows = await db.select().from(studioSetting);
	const details = { ...DEFAULTS };
	for (const row of rows) {
		if ((STUDIO_FIELDS as readonly string[]).includes(row.key)) {
			details[row.key as keyof StudioDetails] = row.value;
		}
	}
	return details;
}

export async function saveStudioDetails(
	database: Database,
	actor: Actor,
	values: Partial<StudioDetails>
) {
	authorize(actor, 'billing.manage');
	const upiId = values.upiId?.trim();
	if (upiId && !/^[\w.-]{2,}@[a-zA-Z][\w.-]*$/.test(upiId)) {
		throw new RuleError('invalid_upi', 'upiId');
	}
	await database.transaction(async (tx) => {
		for (const key of STUDIO_FIELDS) {
			const value = values[key]?.trim();
			if (value === undefined) continue;
			await tx
				.insert(studioSetting)
				.values({ key, value })
				.onConflictDoUpdate({ target: studioSetting.key, set: { value } });
		}
		await audit(tx, actor, {
			action: 'studio.update',
			entity: 'studio_setting',
			entityId: 'studio'
		});
	});
}
