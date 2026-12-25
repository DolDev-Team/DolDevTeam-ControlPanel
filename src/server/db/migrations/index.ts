import 'server-only'
import { isDbError } from '../errors'
import type { Database } from '../types'
import { sql as initialSql, version as initialVersion } from './0001_initial'
import {
  sql as operationsSql,
  version as operationsVersion,
} from './0002_operations'

export interface Migration {
  version: number
  sql: string
}

/** In order. Each migration's SQL records its own version */
export const MIGRATIONS: Migration[] = [
  { version: initialVersion, sql: initialSql },
  { version: operationsVersion, sql: operationsSql },
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version

/** The migrations a database at this version still needs */
export function pendingMigrations(currentVersion: number): Migration[] {
  return MIGRATIONS.filter(({ version }) => version > currentVersion)
}

/** The SQL to paste into the Supabase SQL Editor, from a given version on */
export function migrationSql(currentVersion = 0): string {
  return pendingMigrations(currentVersion)
    .map(({ sql }) => sql)
    .join('\n')
}

/**
 * The schema version a database reports: 0 when the schema is not there yet.
 */
export async function getSchemaVersion(db: Database): Promise<number> {
  try {
    const rows = await db.select('schema_migrations', {
      columns: ['version'],
      orderBy: [{ column: 'version', ascending: false }],
      limit: 1,
    })
    return rows.length ? Number(rows[0].version) : 0
  } catch (error) {
    if (isDbError(error) && error.code === 'missing_schema') return 0
    throw error
  }
}
