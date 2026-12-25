import 'server-only'
import { z } from 'zod'
import { isDbError } from '../db/errors'
import type { Database, Row } from '../db/types'
import { decryptSecret, encryptSecret } from '../secrets'
import type { Actor } from './shared'

/** Settings of the panel itself, one row per key. A secret is encrypted and never read back */

const settingRow = z.object({
  key: z.string().min(1),
  value: z.unknown(),
  secretHint: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
})

export type Setting = z.output<typeof settingRow>

/** Binds an encrypted value to its key, so it does not decrypt under another one */
const contextOf = (key: string) => `setting:${key}`

/** The last characters of a secret: enough to recognise it, not to use it */
export function hintOf(secret: string): string {
  return secret.length > 12 ? `…${secret.slice(-4)}` : '…'
}

function parseSetting(row: Row): Setting {
  return settingRow.parse({
    key: row.key,
    value: row.value ?? null,
    secretHint: row.secret_hint,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  })
}

/** One setting, or null. Also null while the database is still on schema version 1 */
export async function findSetting(
  db: Database,
  key: string
): Promise<Setting | null> {
  try {
    const [row] = await db.select('settings', { where: { key }, limit: 1 })
    return row ? parseSetting(row) : null
  } catch (error) {
    if (isDbError(error) && error.code === 'missing_schema') return null
    throw error
  }
}

/** The secret of one setting, or null when there is none or it cannot be read */
export async function readSettingSecret(
  db: Database,
  key: string
): Promise<string | null> {
  try {
    const [row] = await db.select('settings', {
      columns: ['key', 'secret'],
      where: { key },
      limit: 1,
    })
    return typeof row?.secret === 'string'
      ? decryptSecret(row.secret, contextOf(key))
      : null
  } catch (error) {
    if (isDbError(error) && error.code === 'missing_schema') return null
    throw error
  }
}

/** Creates or replaces a setting. A secret left out keeps the one that is stored */
export async function saveSetting(
  db: Database,
  key: string,
  { value = null, secret }: { value?: unknown; secret?: string },
  actor: Actor
): Promise<Setting> {
  const now = new Date().toISOString()
  const patch: Row = {
    value,
    updated_at: now,
    updated_by: actor.name,
    ...(secret === undefined
      ? {}
      : {
          secret: encryptSecret(secret, contextOf(key)),
          secret_hint: hintOf(secret),
        }),
  }
  const [updated] = await db.update('settings', { key }, patch)
  if (updated) return parseSetting(updated)
  const [created] = await db.insert('settings', [
    { key, secret: null, secret_hint: null, created_at: now, ...patch },
  ])
  return parseSetting(created)
}

/** Forgets a setting with its secret. Nothing happens when there is none */
export async function deleteSetting(db: Database, key: string): Promise<void> {
  await db.delete('settings', { key })
}
