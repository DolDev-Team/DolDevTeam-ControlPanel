import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { connectorType } from '~/lib/connectors'
import type { Database, Row } from '../db/types'
import { decryptSecret, encryptSecret } from '../secrets'
import {
  RepositoryError,
  conflictOrMissing,
  nextTimestamp,
  notFound,
  parseRows,
} from './shared'
import type { Actor } from './shared'

const HINT_LENGTH = 4
/** Below this, four characters would give away too much of the secret */
const HINT_MIN_SECRET = 16

const connectorRow = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  environmentId: z.string().nullable(),
  type: z.string().min(1),
  name: z.string(),
  config: z.record(z.string()),
  /** null when no secret is stored; else how it ends, or an empty text */
  secretHint: z.string().nullable(),
  expiresAt: z.string().nullable(),
  checkOk: z.boolean().nullable(),
  checkedAt: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
})

/** A connection as the browser may see it: that there is a secret, never which */
export type Connector = z.output<typeof connectorRow>

function parseConnector(row: Row) {
  return connectorRow.safeParse({
    id: row.id,
    projectId: row.project_id,
    environmentId: row.environment_id,
    type: row.type,
    name: row.name,
    config: row.config,
    secretHint: row.secret_hint,
    expiresAt: row.expires_at,
    checkOk: row.check_ok,
    checkedAt: row.checked_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  })
}

export async function listConnectors(
  db: Database,
  projectId?: string
): Promise<Connector[]> {
  const rows = await db.select('connectors', {
    where: projectId ? { project_id: projectId } : undefined,
    orderBy: [{ column: 'created_at' }],
  })
  return parseRows('connectors', rows, parseConnector).rows
}

export async function findConnector(
  db: Database,
  projectId: string,
  id: string
): Promise<Connector> {
  const rows = await db.select('connectors', {
    where: { id, project_id: projectId },
    limit: 1,
  })
  const [connector] = parseRows('connectors', rows, parseConnector).rows
  if (!connector) throw notFound()
  return connector
}

export interface ConnectorInput {
  type: string
  name: string
  environmentId: string | null
  config: Record<string, string | null>
  /** Empty keeps the stored one */
  secret?: string | null
  expiresAt: string | null
}

/** Binds a stored secret to its own row */
function secretContext(id: string): string {
  return `connector:${id}`
}

/** The columns a new secret changes, none when there is no new one */
function secretColumns(id: string, secret: string | null | undefined): Row {
  const value = secret?.trim()
  if (!value) return {}
  return {
    secret: encryptSecret(value, secretContext(id)),
    secret_hint:
      value.length >= HINT_MIN_SECRET && !value.includes('\n')
        ? value.slice(-HINT_LENGTH)
        : '',
    // What was true of the old secret says nothing about this one
    check_ok: null,
    checked_at: null,
  }
}

function cleanConfig(
  config: Record<string, string | null>
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(config).flatMap(([key, value]) =>
      value?.trim() ? [[key, value.trim()]] : []
    )
  )
}

async function assertEnvironment(
  db: Database,
  projectId: string,
  environmentId: string | null
): Promise<void> {
  if (environmentId === null) return
  const found = await db.count('environments', {
    id: environmentId,
    project_id: projectId,
  })
  if (found === 0) {
    throw new RepositoryError('invalid', 'Môi trường này không còn', {
      fieldErrors: { environmentId: ['Môi trường này không còn'] },
    })
  }
}

export async function createConnector(
  db: Database,
  projectId: string,
  input: ConnectorInput,
  actor: Actor
): Promise<Connector> {
  await assertEnvironment(db, projectId, input.environmentId)
  const id = randomUUID()
  const now = new Date().toISOString()
  const [row] = await db.insert('connectors', [
    {
      id,
      project_id: projectId,
      environment_id: input.environmentId,
      type: input.type,
      name: input.name,
      config: cleanConfig(input.config),
      secret: null,
      secret_hint: null,
      expires_at: input.expiresAt,
      check_ok: null,
      checked_at: null,
      created_at: now,
      updated_at: now,
      updated_by: actor.name,
      ...secretColumns(id, input.secret),
    },
  ])
  return connectorRow.parse(parseConnector(row).data)
}

/**
 * Changes a connection. An address change forgets the last check, and asks for the
 * secret again: otherwise someone who may edit but never saw the secret could point
 * it at a server of their own and have it sent there.
 */
export async function updateConnector(
  db: Database,
  current: Connector,
  input: ConnectorInput,
  { actor, expectedUpdatedAt }: { actor: Actor; expectedUpdatedAt: string }
): Promise<Connector> {
  if (input.type !== current.type) {
    throw new RepositoryError('invalid', 'Không đổi được loại của kết nối')
  }
  await assertEnvironment(db, current.projectId, input.environmentId)
  const config = cleanConfig(input.config)
  const addresses = (connectorType(current.type)?.fields ?? []).filter(
    ({ type }) => type === 'url'
  )
  const moved = addresses.some(({ key }) => config[key] !== current.config[key])
  if (moved && current.secretHint !== null && !input.secret?.trim()) {
    const message = 'Địa chỉ đã đổi, hãy nhập lại khoá của địa chỉ mới'
    throw new RepositoryError('invalid', message, {
      fieldErrors: { secret: [message] },
    })
  }
  const [row] = await db.update(
    'connectors',
    { id: current.id, updated_at: expectedUpdatedAt },
    {
      environment_id: input.environmentId,
      name: input.name,
      config,
      expires_at: input.expiresAt,
      updated_at: nextTimestamp(expectedUpdatedAt),
      updated_by: actor.name,
      ...secretColumns(current.id, input.secret),
    }
  )
  if (!row) throw await conflictOrMissing(db, 'connectors', { id: current.id })
  return connectorRow.parse(parseConnector(row).data)
}

export async function deleteConnector(db: Database, id: string): Promise<void> {
  if ((await db.delete('connectors', { id })) === 0) throw notFound()
}

/** The only reader of a secret. What it returns must not leave the server */
export async function readConnectorSecret(
  db: Database,
  id: string
): Promise<string | null> {
  const [row] = await db.select('connectors', {
    columns: ['secret'],
    where: { id },
    limit: 1,
  })
  return typeof row?.secret === 'string'
    ? decryptSecret(row.secret, secretContext(id))
    : null
}

/** Notes how a check went, without touching the stamp a form compares */
export async function recordConnectorCheck(
  db: Database,
  id: string,
  ok: boolean
): Promise<Connector> {
  const [row] = await db.update(
    'connectors',
    { id },
    { check_ok: ok, checked_at: new Date().toISOString() }
  )
  if (!row) throw notFound()
  return connectorRow.parse(parseConnector(row).data)
}
