import { DATABASE_URL } from '$app/env/private';
import { createDatabase } from './client';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

export const database = createDatabase(DATABASE_URL);
export const db = database.db;
export type { Db, Database } from './client';
