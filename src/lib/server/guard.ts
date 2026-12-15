import { error, invalid } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { m } from '#lib/paraglide/messages.js';
import type { Actor } from '#lib/domain/permissions.ts';
import { ForbiddenError, RuleError } from './services/errors';

/** The signed-in person with studio access, or a 401. */
export function requireActor(): Actor {
	const { locals } = getRequestEvent();
	if (!locals.actor) error(401, m.not_allowed());
	return locals.actor;
}

/** Translated text for a RuleError code. */
export function ruleMessage(code: string): string {
	const translate = (m as unknown as Record<string, (() => string) | undefined>)[`err_${code}`];
	return translate ? translate() : m.something_wrong();
}

type IssueBuilder = Record<string, ((message: string) => unknown) | undefined>;

/**
 * Limits field issues to fields the form really has. The form's `issue` proxy accepts any
 * name, so an issue on a service-only field (such as `guardians`) would never be shown.
 * `aliases` maps service field names to form field names; anything else becomes a form-level issue.
 */
export function formIssues(
	issue: unknown,
	schema: { entries: Record<string, unknown> },
	aliases: Record<string, string> = {}
): IssueBuilder {
	const builder = issue as IssueBuilder;
	const names = [...Object.keys(schema.entries), ...Object.keys(aliases)];
	return Object.fromEntries(names.map((name) => [name, builder[aliases[name] ?? name]]));
}

/**
 * Runs a service call from a remote function: permission failures become 403s and
 * rule failures become translated form issues (on the right field when possible).
 */
export async function guard<T>(fn: () => T | Promise<T>, issue?: unknown): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof ForbiddenError) error(403, m.not_allowed());
		if (e instanceof RuleError) {
			const message = ruleMessage(e.code);
			const fieldIssue = e.field ? (issue as IssueBuilder | undefined)?.[e.field] : undefined;
			invalid(fieldIssue ? (fieldIssue(message) as string) : message);
		}
		throw e;
	}
}

/** Like `guard`, for queries and commands: rule failures become 400s with translated text. */
export async function guardCall<T>(fn: () => T | Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof ForbiddenError) error(403, m.not_allowed());
		if (e instanceof RuleError) error(400, ruleMessage(e.code));
		throw e;
	}
}
