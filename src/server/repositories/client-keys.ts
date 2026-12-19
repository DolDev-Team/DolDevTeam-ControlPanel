import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ClientKeyKind } from '~/lib/project-schema'
import { CLIENT_KEY_KINDS } from '~/lib/project-schema'
import type { Database, Row } from '../db/types'
import { notFound, parseRows } from './shared'
import type { Actor } from './shared'

const PREFIX: Record<ClientKeyKind, string> = { public: 'cpk', server: 'csk' }
const KEY_BYTES = 24
const HINT_LENGTH = 4

const keyRow = z.object({
  id: z.string().min(1),
  environmentId: z.string().min(1),
  kind: z.enum(CLIENT_KEY_KINDS),
  name: z.string(),
  /** A public key is in every copy of the app, so it can be shown again */
  publicValue: z.string().nullable(),
  hint: z.string(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
})

export type ClientKey = z.output<typeof keyRow>

function parseKey(row: Row) {
  return keyRow.safeParse({
    id: row.id,
    environmentId: row.environment_id,
    kind: row.kind,
    name: row.name,
    publicValue: row.public_value,
    hint: row.hint,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    createdBy: row.created_by,
  })
}

/** How a key is looked up. It is long and random, so a plain hash is enough */
export function hashClientKey(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export interface NewClientKey {
  projectId: string
  environmentId: string
  kind: ClientKeyKind
  name: string
}

/** A key and the row that stores it. Only a public key's row can give it back */
export function buildClientKey(
  { projectId, environmentId, kind, name }: NewClientKey,
  actor: Actor,
  now: string
): { value: string; row: Row } {
  const value = `${PREFIX[kind]}_${randomBytes(KEY_BYTES).toString(
    'base64url'
  )}`
  return {
    value,
    row: {
      id: randomUUID(),
      project_id: projectId,
      environment_id: environmentId,
      kind,
      name,
      public_value: kind === 'public' ? value : null,
      hint: value.slice(-HINT_LENGTH),
      key_hash: hashClientKey(value),
      revoked_at: null,
      created_at: now,
      created_by: actor.name,
    },
  }
}

/** The keys of a project, working ones first */
export async function listClientKeys(
  db: Database,
  projectId: string
): Promise<ClientKey[]> {
  const rows = await db.select('client_keys', {
    where: { project_id: projectId },
    orderBy: [{ column: 'created_at' }],
  })
  const keys = parseRows('client_keys', rows, parseKey).rows
  return [
    ...keys.filter((key) => !key.revokedAt),
    ...keys.filter((key) => key.revokedAt),
  ]
}

/** Creates a key. The value is returned this once */
export async function createClientKey(
  db: Database,
  input: NewClientKey,
  actor: Actor
): Promise<{ key: ClientKey; value: string }> {
  const { value, row } = buildClientKey(input, actor, new Date().toISOString())
  const [created] = await db.insert('client_keys', [row])
  return { key: keyRow.parse(parseKey(created).data), value }
}

/** Ends a key for good. The row stays, so the log still has something to name */
export async function revokeClientKey(
  db: Database,
  projectId: string,
  id: string
): Promise<ClientKey> {
  const [row] = await db.update(
    'client_keys',
    { id, project_id: projectId, revoked_at: null },
    { revoked_at: new Date().toISOString() }
  )
  if (!row) throw notFound()
  return keyRow.parse(parseKey(row).data)
}
