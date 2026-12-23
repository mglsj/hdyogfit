import { CLAUDE_DATABASE_URL, DATABASE_URL } from '$app/env/private';
import { claudeAddress } from './claude-login';
import { createDatabase } from './client';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

export const database = createDatabase(DATABASE_URL);
export const db = database.db;
/** Claude's limited login to the same database, when it is set up. */
export const claudeUrl = claudeAddress(DATABASE_URL, CLAUDE_DATABASE_URL);
export type { Db, Database } from './client';
