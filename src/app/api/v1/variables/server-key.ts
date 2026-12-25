import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import { clientIp, createRateLimiter } from '~/server/auth/rate-limit'
import type { RateResult } from '~/server/auth/rate-limit'
import type { Database } from '~/server/db'
import { hashClientKey } from '~/server/repositories/client-keys'

/** Requests a minute. A build asks once, so this only ever stops a flood */
const PER_CLIENT_LIMIT = 60
/** Everybody together, where nothing trustworthy says who is asking */
const SHARED_LIMIT = 300
const SHARED_KEY = 'shared'
/** How much of a key its row keeps in the open, as buildClientKey writes it */
const HINT_LENGTH = 4
const SERVER_KEY = /^Bearer +(csk_[A-Za-z0-9_-]{16,128})$/i

const limiter = createRateLimiter({
  limit: (key) => (key === SHARED_KEY ? SHARED_LIMIT : PER_CLIENT_LIMIT),
  windowMs: 60_000,
})

/** Counts one request, before the database hears of it */
export function takeKeyRequest(headers: Headers): RateResult {
  return limiter.take(clientIp(headers) ?? SHARED_KEY)
}

/** Forgets all counts, for tests */
export function resetKeyRequests(): void {
  limiter.clear()
}

/** Which project and environment a server key opens */
export interface ServerKeyScope {
  projectId: string
  environmentId: string
}

/** Compares two hashes without telling by its speed how much of them is the same */
function isSameHash(stored: unknown, given: string): boolean {
  if (typeof stored !== 'string' || stored.length !== given.length) return false
  return timingSafeEqual(Buffer.from(stored), Buffer.from(given))
}

/**
 * The scope of the key in an Authorization header. null for any key that does not work:
 * missing, malformed, unknown, revoked, or a public one, which every copy of the app has.
 * The database is only asked for keys that end the same: a hash is never a filter there.
 */
export async function findServerKey(
  db: Database,
  authorization: string | null
): Promise<ServerKeyScope | null> {
  const value = SERVER_KEY.exec(authorization?.trim() ?? '')?.[1]
  if (!value) return null
  const candidates = await db.select('client_keys', {
    columns: ['project_id', 'environment_id', 'key_hash'],
    where: {
      kind: 'server',
      hint: value.slice(-HINT_LENGTH),
      revoked_at: null,
    },
  })
  const hash = hashClientKey(value)
  const row = candidates.find((candidate) =>
    isSameHash(candidate.key_hash, hash)
  )
  if (!row) return null
  return {
    projectId: String(row.project_id),
    environmentId: String(row.environment_id),
  }
}
