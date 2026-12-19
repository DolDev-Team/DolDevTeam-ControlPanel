import 'server-only'
import type { z } from 'zod'
import { parseTimestamp } from '~/lib/timestamps'
import type { Database, Row, TableName, Where } from '../db/types'

/**
 * Helpers every repository shares. Repositories take the database as a parameter, so
 * a test can hand them any.
 */

const STATUS_BY_CODE = {
  conflict: 409,
  not_found: 404,
  slug_taken: 409,
  name_taken: 409,
  email_taken: 409,
  in_use: 409,
  not_deletable: 409,
  last_owner: 409,
  self_change: 409,
  owner_only: 403,
  invalid: 422,
  not_an_image: 422,
  nothing_to_publish: 409,
  encryption_unavailable: 409,
} as const

export type RepositoryErrorCode = keyof typeof STATUS_BY_CODE

interface RepositoryErrorOptions {
  fieldErrors?: Record<string, string[]>
  details?: Record<string, unknown>
}

/**
 * A refusal a route handler can show as it is: the message is fixed Vietnamese
 * text from this code, and `details` only holds what the UI needs next.
 */
export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode
  readonly status: number
  readonly fieldErrors?: Record<string, string[]>
  readonly details?: Record<string, unknown>

  constructor(
    code: RepositoryErrorCode,
    message: string,
    options: RepositoryErrorOptions = {}
  ) {
    super(message)
    this.name = 'RepositoryError'
    this.code = code
    this.status = STATUS_BY_CODE[code]
    this.fieldErrors = options.fieldErrors
    this.details = options.details
  }
}

/** True for a RepositoryError, also when bundling produced two copies */
export function isRepositoryError(error: unknown): error is RepositoryError {
  return (
    error instanceof RepositoryError ||
    (error as Error)?.name === 'RepositoryError'
  )
}

/** Who is making a change. AdminSession fits this shape */
export interface Actor {
  id: string
  email: string
  name: string
}

/** A row that failed validation. Reported to the admin, never thrown */
export interface InvalidRow {
  table: TableName
  id: string
  issues: string[]
}

export interface ParsedRows<T> {
  rows: T[]
  invalid: InvalidRow[]
}

/** Text a database cannot hold fails as bad input, not later as a 500 */
export function hasUnstorableText(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes('\u0000') || !value.isWellFormed()
  }
  if (Array.isArray(value)) return value.some(hasUnstorableText)
  if (value && typeof value === 'object') {
    return Object.entries(value).some(
      ([key, item]) => hasUnstorableText(key) || hasUnstorableText(item)
    )
  }
  return false
}

/** Readable lines from a zod error, with the path of each problem */
export function issueLines(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
}

/** The primary key of a row as text, also when the row is broken */
function rowId(row: Row): string {
  return typeof row.id === 'string' ? row.id : String(row.id ?? '')
}

/** Validates each row on its own, so one bad row costs only itself */
export function parseRows<T>(
  table: TableName,
  rows: Row[],
  parse: (row: Row) => z.SafeParseReturnType<unknown, T>
): ParsedRows<T> {
  const result: ParsedRows<T> = { rows: [], invalid: [] }
  for (const row of rows) {
    const parsed = parse(row)
    if (parsed.success) {
      result.rows.push(parsed.data)
    } else {
      result.invalid.push({
        table,
        id: rowId(row),
        issues: issueLines(parsed.error),
      })
    }
  }
  return result
}

/**
 * A new updated_at, always later than the one it replaces. Two saves within one
 * millisecond, or a server with a slower clock, would otherwise leave the value
 * unchanged and the next compare-and-set would pass when it must not.
 */
export function nextTimestamp(previous?: unknown): string {
  // A stamp that is not an instant, such as infinity, has no later value to beat
  const instant = typeof previous === 'string' ? parseTimestamp(previous) : null
  const now = Date.now()
  return new Date(
    instant === null ? now : Math.max(now, Date.parse(instant) + 1)
  ).toISOString()
}

/** The refusal for a row that does not exist */
export function notFound(): RepositoryError {
  return new RepositoryError('not_found', 'Không tìm thấy nội dung này')
}

/** Someone else saved first. The dialog names them when it can */
export function conflict(
  updatedAt: unknown,
  updatedBy: unknown
): RepositoryError {
  return new RepositoryError(
    'conflict',
    'Nội dung vừa được người khác cập nhật',
    { details: { updatedAt: updatedAt ?? null, updatedBy: updatedBy ?? null } }
  )
}

/** Tables whose rows remember who changed them last */
const REMEMBERS_WHO: TableName[] = [
  'projects',
  'roles',
  'connectors',
  'documents',
]

/** The answer to a failed compare-and-set: says who got there first */
export async function conflictOrMissing(
  db: Database,
  table: TableName,
  where: Where
): Promise<RepositoryError> {
  const columns = REMEMBERS_WHO.includes(table)
    ? ['updated_at', 'updated_by']
    : ['updated_at']
  const [current] = await db.select(table, { columns, where, limit: 1 })
  return current ? conflict(current.updated_at, current.updated_by) : notFound()
}
