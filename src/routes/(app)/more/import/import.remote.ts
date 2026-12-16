import * as v from 'valibot';
import { redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { database, db } from '#lib/server/db/index.ts';
import { guard, guardCall, requireActor } from '#lib/server/guard.ts';
import {
	applyImport,
	decideImport,
	importOverview,
	latestImport,
	reconcileImport,
	retryImportFailures,
	setImportBatches,
	stageImport
} from '#lib/server/services/imports.ts';
import { RuleError } from '#lib/server/services/errors.ts';
import { fingerprint, readWorkbook } from '#lib/import/xlsx-read.ts';
import { CHOICES } from '#lib/import/plan.ts';

const MAX_BYTES = 5 * 1024 * 1024;
const id = v.pipe(v.string(), v.uuid());

/** The latest upload with its counts and questions, or null before the first upload. */
export const getImport = query(() =>
	guardCall(async () => {
		const actor = requireActor();
		const runId = await latestImport(db, actor);
		return runId ? importOverview(db, actor, runId) : null;
	})
);

export const uploadWorkbook = form(v.object({ file: v.file() }), async ({ file }, issue) => {
	const actor = requireActor();
	await guard(async () => {
		if (file.size === 0 || file.size > MAX_BYTES) throw new RuleError('not_a_workbook', 'file');
		const bytes = new Uint8Array(await file.arrayBuffer());
		let workbook;
		try {
			workbook = await readWorkbook(bytes);
		} catch {
			throw new RuleError('not_a_workbook', 'file');
		}
		return stageImport(database, actor, {
			fileName: file.name,
			fingerprint: await fingerprint(bytes),
			workbook
		});
	}, issue);
	redirect(303, '/more/import');
});

/** Saves the default batches as soon as one is picked. */
export const saveImportBatches = command(
	v.object({ runId: id, juniorBatchId: v.nullable(id), seniorBatchId: v.nullable(id) }),
	async ({ runId, ...settings }) => {
		const actor = requireActor();
		await guardCall(() => setImportBatches(database, actor, runId, settings));
		void getImport().refresh();
	}
);

export const decide = command(
	v.object({
		key: v.pipe(v.string(), v.maxLength(500)),
		choice: v.nullable(v.picklist(CHOICES)),
		target: v.optional(v.nullable(v.pipe(v.string(), v.maxLength(500))))
	}),
	async (input) => {
		const actor = requireActor();
		await guardCall(() => decideImport(database, actor, input));
		void getImport().refresh();
	}
);

/** Brings in the next few records; the page calls it until nothing is left. */
export const applyNext = command(id, async (runId) => {
	const actor = requireActor();
	return guardCall(() => applyImport(database, actor, runId, 10));
});

export const retryFailures = command(id, async (runId) => {
	const actor = requireActor();
	await guardCall(() => retryImportFailures(database, actor, runId));
	void getImport().refresh();
});

export const getCheck = query(id, (runId) =>
	guardCall(() => reconcileImport(db, requireActor(), runId))
);
