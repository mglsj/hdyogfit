import { getTableName, is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import * as schema from '../db/schema';

// schema re-exports the Better Auth tables. Walk references, including forward declarations.
function orderedTables() {
	const ordered = new Set<PgTable>();
	const visiting = new Set<PgTable>();
	function visit(table: PgTable) {
		if (ordered.has(table)) return;
		if (visiting.has(table)) throw Error('Cyclic backup dependencies');
		visiting.add(table);
		for (const fk of getTableConfig(table).foreignKeys) visit(fk.reference().foreignTable);
		ordered.add(table);
	}
	// Restore journals before re-enabling historical period locks.
	visit(schema.journal);
	for (const value of Object.values(schema)) if (is(value, PgTable)) visit(value);
	return [...ordered].map((table) => ({ table, name: getTableName(table) }));
}
export const tables = orderedTables();
