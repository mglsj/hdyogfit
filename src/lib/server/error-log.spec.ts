import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeError, logError } from './error-log';

afterEach(() => vi.restoreAllMocks());

/** Shaped like a failed save: Drizzle's message holds the values, Postgres's `detail` too. */
function failedSave() {
	const postgres = Object.assign(new Error('duplicate key value: Asha Verma'), {
		name: 'NeonDbError',
		code: '23505',
		table: 'member',
		constraint: 'member_phone_key',
		detail: 'Key (phone)=(+919876543210) already exists.'
	});
	return new Error(
		'Failed query: insert into member\nparams: Asha Verma,+919876543210\nat Asha 10:30:00',
		{
			cause: postgres
		}
	);
}

describe('error log', () => {
	it('says what failed and where, but never the details being saved', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		logError('request failed', failedSave(), { route: '/members/[id]/edit' });
		const line = String(log.mock.calls[0][0]);
		expect(line).not.toMatch(/Asha|98765/);
		expect(JSON.parse(line)).toMatchObject({
			what: 'request failed',
			route: '/members/[id]/edit',
			error: {
				name: 'Error',
				at: expect.arrayContaining([expect.stringContaining('error-log.spec')]),
				cause: { code: '23505', table: 'member', constraint: 'member_phone_key' }
			}
		});
	});

	it('leaves out where it happened when the message was changed afterwards', () => {
		const error = new Error('note:\nat Asha 10:30:00');
		// Node writes the stack when it is first read, with the message of that moment.
		expect(error.stack).toContain('Asha');
		error.message = 'Something else';
		expect(describeError(error).at).toBeUndefined();
	});

	it('keeps the message of a mistake in the code', () => {
		expect(describeError(new TypeError('x is not a function')).message).toBe('x is not a function');
		expect(describeError(new SyntaxError('Unexpected token A in "Asha"')).message).toBeUndefined();
		expect(describeError('Asha Verma')).toEqual({ name: 'string' });
	});

	it('copes with an error that is its own cause', () => {
		const error = new Error('x');
		error.cause = error;
		expect(() => logError('loop', error)).not.toThrow();
	});
});
