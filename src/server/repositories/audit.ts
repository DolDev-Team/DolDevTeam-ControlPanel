import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { AuditAction } from '~/lib/audit-actions'
import { isDbError } from '../db/errors'
import type { Database, Row, Where } from '../db/types'
import { parseRows } from './shared'

export interface AuditEntry {
  action: AuditAction
  actor?: { id: string; email: string } | null
  projectId?: string | null
  environmentId?: string | null
  module?: string | null
  entityType?: string | null
  entityId?: string | null
  /** The name people know the thing by, kept because the thing may be deleted */
  entityLabel?: string | null
  /** What changed, from and to. Never a secret: callers pass views, not rows */
  before?: unknown
  after?: unknown
  ip?: string | null
}

const auditRow = z.object({
  id: z.string().min(1),
  actorId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  action: z.string().min(1),
  projectId: z.string().nullable(),
  environmentId: z.string().nullable(),
  module: z.string().nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  entityLabel: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ip: z.string().nullable(),
  createdAt: z.string().datetime(),
})

export type AuditRecord = z.output<typeof auditRow>

function parseAuditRow(row: Row) {
  return auditRow.safeParse({
    id: row.id,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    action: row.action,
    projectId: row.project_id,
    environmentId: row.environment_id,
    module: row.module,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityLabel: row.entity_label,
    before: row.before,
    after: row.after,
    ip: row.ip,
    createdAt: row.created_at,
  })
}

/**
 * Records one action. It never throws: the change it describes has already been made,
 * so a failed insert must not turn a saved edit into an error. Only the error code is
 * logged.
 */
export async function writeAudit(
  db: Database,
  entry: AuditEntry
): Promise<void> {
  try {
    await db.insert(
      'audit_logs',
      [
        {
          id: randomUUID(),
          actor_id: entry.actor?.id ?? null,
          actor_email: entry.actor?.email ?? null,
          action: entry.action,
          project_id: entry.projectId ?? null,
          environment_id: entry.environmentId ?? null,
          module: entry.module ?? null,
          entity_type: entry.entityType ?? null,
          entity_id: entry.entityId ?? null,
          entity_label: entry.entityLabel ?? null,
          before: entry.before ?? null,
          after: entry.after ?? null,
          ip: entry.ip ?? null,
          created_at: new Date().toISOString(),
        },
      ],
      { returning: ['id'] }
    )
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(
      `Audit not written: ${entry.action} (${
        isDbError(error) ? error.code : 'unknown'
      })`
    )
  }
}

export interface AuditFilter {
  projectId?: string
  action?: string
  actorId?: string
  /** One thing, such as one user of an app */
  entity?: { type: string; id: string }
}

export interface AuditPage {
  rows: AuditRecord[]
  total: number
  page: number
  pageSize: number
}

/** One page of the log, newest first */
export async function listAudit(
  db: Database,
  filter: AuditFilter = {},
  { page = 1, pageSize = 50 }: { page?: number; pageSize?: number } = {}
): Promise<AuditPage> {
  const where: Where = {}
  if (filter.projectId) where.project_id = filter.projectId
  if (filter.action) where.action = filter.action
  if (filter.actorId) where.actor_id = filter.actorId
  if (filter.entity) {
    where.entity_type = filter.entity.type
    where.entity_id = filter.entity.id
  }
  const [total, rows] = await Promise.all([
    db.count('audit_logs', where),
    db.select('audit_logs', {
      where,
      orderBy: [{ column: 'created_at', ascending: false }],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
  ])
  return {
    rows: parseRows('audit_logs', rows, parseAuditRow).rows,
    total,
    page,
    pageSize,
  }
}

/**
 * Wrong step-up passwords of one session in one time window. Log rows cannot be
 * changed or lost to a restart, and every instance sees the same count, which an
 * in-memory counter on Vercel could not offer.
 */
export function countStepUpFailures(
  db: Database,
  actorId: string,
  window: string
): Promise<number> {
  return db.count('audit_logs', {
    action: 'auth.step_up_failed',
    actor_id: actorId,
    entity_id: window,
  })
}

/** Counts failed bootstrap logins in one time bucket, for its budget */
export function countBootstrapFailures(
  db: Database,
  bucket: string
): Promise<number> {
  return db.count('audit_logs', {
    action: 'bootstrap.failed',
    entity_id: bucket,
  })
}
