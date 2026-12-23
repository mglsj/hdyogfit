import * as v from 'valibot';
import { ORIGIN } from '$app/env/private';
import { command, form, query } from '$app/server';
import { getAuth } from '#lib/server/auth.ts';
import { claudeUrl, database, db } from '#lib/server/db/index.ts';
import { guard, guardCall, requireActor } from '#lib/server/guard.ts';
import { createKey, listKeys, removeKey, setKeyOn } from '#lib/server/services/api-keys.ts';
import { KEY_DAYS } from './key-days.ts';

const uuid = v.pipe(v.string(), v.uuid());

export const getKeys = query(() => guardCall(() => listKeys(db, requireActor())));

/** Whether this studio has the limited login that direct database changes need. */
export const getDatabaseReady = query(() => {
	requireActor();
	return Boolean(claudeUrl);
});

/** Answers with the key itself, once: it is never stored readable or sent again. */
export const addKey = form(
	v.object({
		name: v.string(),
		change: v.optional(v.boolean(), false),
		database: v.optional(v.boolean(), false),
		days: v.picklist(KEY_DAYS)
	}),
	async (data, issue) => {
		const actor = requireActor();
		const { secret } = await guard(
			() =>
				createKey(db, getAuth().api, actor, {
					name: data.name,
					change: data.change,
					database: data.database && Boolean(claudeUrl),
					days: data.days === 'never' ? null : Number(data.days)
				}),
			issue
		);
		void getKeys().refresh();
		return { secret, address: `${ORIGIN}/mcp` };
	}
);

export const switchKey = command(v.object({ id: uuid, on: v.boolean() }), async ({ id, on }) => {
	await guardCall(() => setKeyOn(database, requireActor(), id, on));
	void getKeys().refresh();
});

export const deleteKey = command(uuid, async (id) => {
	await guardCall(() => removeKey(database, requireActor(), id));
	void getKeys().refresh();
});
