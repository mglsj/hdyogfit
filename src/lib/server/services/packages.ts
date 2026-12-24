import { and, asc, desc, eq, lte } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { packagePrice, pkg } from '../db/schema';
import type { StudioDate } from '#lib/domain/calendar.ts';
import type { Actor } from '#lib/domain/permissions.ts';
import { priceOn } from '#lib/domain/pricing.ts';
import { audit } from './audit';
import { authorize, RuleError } from './errors';

/** The studio's packages as agreed in docs/BUSINESS_RULES.md. */
const STUDIO_PACKAGES = [
	{
		id: 'senior',
		nameEn: 'Adult',
		nameHi: 'बड़े',
		composition: ['senior'],
		perClass: 50,
		monthly: 1000
	},
	{
		id: 'junior',
		nameEn: 'Kid',
		nameHi: 'बच्चा',
		composition: ['junior'],
		perClass: 30,
		monthly: 800
	},
	{
		id: 'junior_siblings',
		nameEn: 'Kid siblings',
		nameHi: 'बच्चे (भाई-बहन)',
		composition: ['junior', 'junior'],
		perClass: 60,
		monthly: 1400
	},
	{
		id: 'couple',
		nameEn: 'Couple',
		nameHi: 'दंपति',
		composition: ['senior', 'senior'],
		perClass: 80,
		monthly: 1800
	},
	{
		id: 'parent_child',
		nameEn: 'Parent and child',
		nameHi: 'माता-पिता और बच्चा',
		composition: ['senior', 'junior'],
		perClass: 70,
		monthly: 1600
	}
];

/** Creates the standard packages and their first prices. Safe to run repeatedly. */
export async function seedPackages(db: Db, effectiveFrom: StudioDate) {
	for (const [sort, p] of STUDIO_PACKAGES.entries()) {
		await db
			.insert(pkg)
			.values({ id: p.id, nameEn: p.nameEn, nameHi: p.nameHi, composition: p.composition, sort })
			.onConflictDoNothing();
		const existing = await db
			.select({ id: packagePrice.id })
			.from(packagePrice)
			.where(eq(packagePrice.packageId, p.id));
		if (existing.length === 0) {
			await db.insert(packagePrice).values({
				packageId: p.id,
				effectiveFrom,
				perClassPaise: p.perClass * 100,
				monthlyPaise: p.monthly * 100
			});
		}
	}
}

export async function listPackages(db: Db, today: StudioDate) {
	const packages = await db.query.pkg.findMany({
		orderBy: [asc(pkg.sort)],
		with: { prices: { orderBy: [asc(packagePrice.effectiveFrom)] } }
	});
	return packages.map(({ prices, ...p }) => ({
		...p,
		current: priceOn(prices, today),
		upcoming: prices.find((price) => price.effectiveFrom > today),
		history: prices
	}));
}

/** Only the rates need refreshing when an owner changes the start date. */
export function planPrices(db: Db, start: StudioDate) {
	return db
		.selectDistinctOn([packagePrice.packageId], {
			packageId: packagePrice.packageId,
			perClassPaise: packagePrice.perClassPaise,
			monthlyPaise: packagePrice.monthlyPaise
		})
		.from(packagePrice)
		.where(lte(packagePrice.effectiveFrom, start))
		.orderBy(asc(packagePrice.packageId), desc(packagePrice.effectiveFrom));
}

export type PriceInput = {
	packageId: string;
	effectiveFrom: StudioDate;
	perClassPaise: number;
	monthlyPaise: number;
	/** Why the price changed, kept in the audit log. */
	reason?: string | null;
};

/**
 * Sets a package price from a date. Prices that already applied are history and
 * can't change, so bills issued under them stay explainable.
 */
export async function setPackagePrice(
	database: Database,
	actor: Actor,
	input: PriceInput,
	today: StudioDate
) {
	authorize(actor, 'packages.manage');
	if (input.effectiveFrom < today) throw new RuleError('price_date_in_past', 'effectiveFrom');
	if (input.perClassPaise < 0 || input.monthlyPaise < 0)
		throw new RuleError('negative_price', 'monthlyPaise');

	await database.transaction(async (tx) => {
		const [found] = await tx.select({ id: pkg.id }).from(pkg).where(eq(pkg.id, input.packageId));
		if (!found) throw new RuleError('not_found');
		const [started] = await tx
			.select({ id: packagePrice.id })
			.from(packagePrice)
			.where(
				and(
					eq(packagePrice.packageId, input.packageId),
					eq(packagePrice.effectiveFrom, input.effectiveFrom)
				)
			);
		if (started && input.effectiveFrom <= today)
			throw new RuleError('price_date_in_past', 'effectiveFrom');

		const values = {
			perClassPaise: input.perClassPaise,
			monthlyPaise: input.monthlyPaise,
			createdBy: actor.userId
		};
		await tx
			.insert(packagePrice)
			.values({ packageId: input.packageId, effectiveFrom: input.effectiveFrom, ...values })
			.onConflictDoUpdate({
				target: [packagePrice.packageId, packagePrice.effectiveFrom],
				set: values
			});
		const { reason, ...data } = input;
		await audit(tx, actor, {
			action: 'package.price',
			entity: 'package',
			entityId: input.packageId,
			reason: reason?.trim() || null,
			data
		});
	});
}
