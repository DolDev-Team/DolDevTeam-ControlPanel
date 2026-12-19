import 'server-only'

export type DbErrorCode =
  | 'unique_violation'
  | 'missing_schema'
  | 'schema_behind'
  | 'permission'
  | 'auth'
  | 'connection'
  | 'unknown'

/** Fixed next steps chosen by this code, never text from the database */
export type DbErrorAdvice = 'expose_public_schema' | 'database_not_configured'

interface DbErrorOptions {
  constraint?: string
  advice?: DbErrorAdvice
  message?: string
}

const CONSTRAINT_NAME = /^[\w$.-]{1,128}$/

/**
 * What callers may see of a database failure: a code and a constraint name.
 * The driver's error is dropped on purpose (no cause, detail, hint, query or
 * URL), because a detail can hold a whole row including password_hash.
 */
export class DbError extends Error {
  readonly code: DbErrorCode
  readonly constraint?: string
  readonly advice?: DbErrorAdvice

  constructor(code: DbErrorCode, options: DbErrorOptions = {}) {
    super(options.message ?? `Database error: ${code}`)
    this.name = 'DbError'
    this.code = code
    if (options.constraint && CONSTRAINT_NAME.test(options.constraint)) {
      this.constraint = options.constraint
    }
    if (options.advice) this.advice = options.advice
  }
}

/** True for a DbError, also when bundling produced two copies of the class */
export function isDbError(error: unknown): error is DbError {
  return error instanceof DbError || (error as Error)?.name === 'DbError'
}

const POSTGREST_CODES: Record<string, DbErrorCode> = {
  '23505': 'unique_violation',
  '42501': 'permission',
  '42P01': 'missing_schema',
  '42883': 'missing_schema',
  PGRST205: 'missing_schema',
  PGRST202: 'missing_schema',
  PGRST106: 'missing_schema',
  PGRST204: 'schema_behind',
  '42703': 'schema_behind',
  PGRST000: 'connection',
  PGRST001: 'connection',
  PGRST002: 'connection',
  PGRST003: 'connection',
  PGRST301: 'auth',
  PGRST302: 'auth',
  PGRST303: 'auth',
}

/** Reads a PostgREST error body without trusting that it is JSON */
function parsePostgrestBody(text: string): {
  empty: boolean
  invalid: boolean
  code?: string
  message?: string
} {
  if (text.trim() === '') return { empty: true, invalid: false }
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { empty: false, invalid: true }
    }
    const { code, message } = parsed as Record<string, unknown>
    return {
      empty: false,
      invalid: false,
      code: typeof code === 'string' ? code : undefined,
      message: typeof message === 'string' ? message : undefined,
    }
  } catch {
    return { empty: false, invalid: true }
  }
}

/** The body code wins over the status; only 23xxx messages name a constraint */
export function fromPostgrestResponse(status: number, text: string): DbError {
  const body = parsePostgrestBody(text)
  const constraint = body.code?.startsWith('23')
    ? body.message?.match(/constraint "([^"]+)"/)?.[1]
    : undefined
  if (body.code && Object.hasOwn(POSTGREST_CODES, body.code)) {
    return new DbError(POSTGREST_CODES[body.code], {
      constraint,
      advice: body.code === 'PGRST106' ? 'expose_public_schema' : undefined,
    })
  }
  if (status >= 500 || body.invalid) return new DbError('connection')
  if (status === 401 || status === 403) return new DbError('auth')
  return new DbError('unknown', { constraint })
}
