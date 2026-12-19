import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { query } from '$app/server';
import { m } from '#lib/paraglide/messages.js';
import { db } from '#lib/server/db/index.ts';
import { guardCall, requireActor } from '#lib/server/guard.ts';
import { billDocument, receiptDocument } from '#lib/server/services/documents.ts';
import { attendanceMonth } from '#lib/server/services/attendance.ts';
import { portalFees, portalHome, portalStatement } from '#lib/server/services/portal.ts';
import { studioDetails } from '#lib/server/services/studio.ts';
import { studioToday } from '#lib/domain/calendar.ts';

const uuid = v.pipe(v.string(), v.uuid());
const month = v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/));

export const getPortalHome = query(() =>
	guardCall(async () => ({
		today: studioToday(),
		...(await portalHome(db, requireActor(), studioToday()))
	}))
);

export const getPortalFees = query(() =>
	guardCall(async () => {
		const [fees, studio] = await Promise.all([portalFees(db, requireActor()), studioDetails(db)]);
		// Only what a family needs to pay by UPI, never the rest of the studio settings.

		return {
			...fees,
			pay: { name: studio.name, upiId: studio.upiId, upiName: studio.upiName }
		};
	})
);

export const getPortalAttendance = query(v.object({ memberId: uuid, month }), (input) =>
	guardCall(async () => {
		const actor = requireActor();
		// Families only: owners use the member's own page.
		if (actor.role !== 'client') error(403, m.not_allowed());
		return attendanceMonth(db, actor, input.memberId, input.month);
	})
);

export const getMyBill = query(uuid, (id) => guardCall(() => billDocument(db, requireActor(), id)));

export const getMyReceipt = query(uuid, (id) =>
	guardCall(() => receiptDocument(db, requireActor(), id))
);

export const getMyStatement = query(
	v.pipe(v.string(), v.regex(/^(member|family):[0-9a-f-]{36}$/)),
	(party) =>
		guardCall(async () => ({
			today: studioToday(),
			...(await portalStatement(db, requireActor(), party))
		}))
);
