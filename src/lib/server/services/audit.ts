import type { Db } from '../db/client';
import { auditEvent } from '../db/schema';
import type { Actor } from '#lib/domain/permissions.ts';

export async function audit(
	db: Db,
	actor: Pick<Actor, 'userId' | 'via'> | null,
	event: {
		action: string;
		entity: string;
		entityId: string;
		reason?: string | null;
		data?: unknown;
	}
) {
	const [saved] = await db
		.insert(auditEvent)
		.values({
			actorUserId: actor?.userId ?? null,
			action: event.action,
			entity: event.entity,
			entityId: event.entityId,
			reason: event.reason ?? null,
			data: event.data ?? null,
			via: actor?.via?.name ?? null,
			viaKeyId: actor?.via?.keyId ?? null
		})
		.returning({ id: auditEvent.id });
	return saved.id;
}
