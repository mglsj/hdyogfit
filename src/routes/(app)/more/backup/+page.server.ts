import { BACKUP_PUBLIC_KEY } from '$app/env/private';
import { desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { auditEvent } from '#lib/server/db/schema.ts';
import { studioToday } from '#lib/domain/calendar.ts';
import { requirePermission } from '../../require-permission';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requirePermission(event, 'backup.download');
	const [last] = await db
		.select({ date: auditEvent.createdAt })
		.from(auditEvent)
		.where(eq(auditEvent.action, 'backup.download'))
		.orderBy(desc(auditEvent.createdAt))
		.limit(1);
	return { configured: Boolean(BACKUP_PUBLIC_KEY), last: last ? studioToday(last.date) : null };
};
