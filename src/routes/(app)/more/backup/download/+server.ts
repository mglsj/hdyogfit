import { BACKUP_PUBLIC_KEY } from '$app/env/private';
import { error } from '@sveltejs/kit';
import { database } from '#lib/server/db/index.ts';
import { buildBackup } from '#lib/server/backup/index.ts';
import { audit } from '#lib/server/services/audit.ts';
import { m } from '#lib/paraglide/messages.js';
import { requirePermission } from '../../../require-permission';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	requirePermission(event, 'backup.download');
	if (!BACKUP_PUBLIC_KEY) error(503, m.backup_missing());
	const { bytes, filename } = await buildBackup(database);
	await audit(database.db, event.locals.actor ?? null, {
		action: 'backup.download',
		entity: 'backup',
		entityId: filename
	});
	return new Response(bytes, {
		headers: {
			'Content-Type': 'application/octet-stream',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'private, no-store'
		}
	});
};
