import { can, type Action, type Actor, type MemberTarget } from '#lib/domain/permissions.ts';

/** The actor is not allowed to do this. Maps to HTTP 403. */
export class ForbiddenError extends Error {
	constructor(action: string) {
		super(`Not allowed: ${action}`);
		this.name = 'ForbiddenError';
	}
}

/** The request breaks a business rule. `code` is a stable key the UI translates. */
export class RuleError extends Error {
	constructor(
		public readonly code: string,
		public readonly field?: string
	) {
		super(code);
		this.name = 'RuleError';
	}
}

/** Throws ForbiddenError unless the actor may perform the action. */
export function authorize(
	actor: Actor,
	action: Action,
	member?: MemberTarget,
	batchId?: string,
	date?: string
): void {
	if (!can(actor, action, member, batchId, date)) throw new ForbiddenError(action);
}
