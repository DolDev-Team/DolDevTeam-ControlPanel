import 'server-only'
import { createHash } from 'node:crypto'
import { getDatabaseConfig, getServerEnv } from '../env'
import { DbError } from './errors'
import { normalizeDatabase } from './normalize'
import { createSupabaseDatabase } from './supabase'
import type { Database, ServerEnv } from './types'

export { DbError, isDbError } from './errors'
export type { DbErrorAdvice, DbErrorCode } from './errors'
export type {
  Database,
  FunctionName,
  Row,
  SelectOptions,
  ServerEnv,
  TableName,
  Where,
  WriteOptions,
} from './types'

let cached: { fingerprint: string; db: Database } | undefined

/**
 * Hash of the connection values, held in memory only. Next dev reloads .env without a
 * restart, so a changed value must reach the connection, and other caches notice a
 * change without holding the key.
 */
export function connectionFingerprint(env: ServerEnv): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        env.SUPABASE_URL ?? '',
        env.SUPABASE_SECRET_KEY ?? '',
        env.SUPABASE_SERVICE_ROLE_KEY ?? '',
      ])
    )
    .digest('hex')
}

/** A connection for this environment, outside the cache */
export function createDatabase(env: ServerEnv): Database {
  return normalizeDatabase(createSupabaseDatabase(env))
}

/**
 * The database for the current environment. Throws a DbError when it is not set up;
 * callers that must tell the states apart read getDatabaseConfig() first.
 */
export async function getDb(): Promise<Database> {
  const env = getServerEnv()
  if (getDatabaseConfig(env).state !== 'ready') {
    throw new DbError('connection', { advice: 'database_not_configured' })
  }
  const fingerprint = connectionFingerprint(env)
  if (cached?.fingerprint !== fingerprint) {
    cached = { fingerprint, db: createDatabase(env) }
  }
  return cached.db
}
