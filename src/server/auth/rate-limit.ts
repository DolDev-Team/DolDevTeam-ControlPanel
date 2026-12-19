import 'server-only'
import { isIP } from 'node:net'
import type { ServerEnv } from '../db/types'
import { getServerEnv, isProxyTrusted, isVercel } from '../env'
import { deviceTokenOwner } from './session'

const MINUTE_MS = 60_000
const MAX_ENTRIES = 10_000

/** A person retyping a password never gets near this */
const PER_CLIENT_LIMIT = 20
/** One bucket for everybody, so it has to leave room for the real owner */
const SHARED_LIMIT = 100
const SHARED_KEY = 'shared'

export interface RateResult {
  allowed: boolean
  retryAfterSeconds: number
}

export interface RateLimiterOptions {
  /** How many calls a key gets per window */
  limit: (key: string) => number
  windowMs: number
  maxEntries?: number
}

export interface RateLimiter {
  take(key: string, now?: number): RateResult
  /** How many keys are being tracked */
  size(): number
  clear(): void
}

/**
 * A fixed-window counter in this process's memory. On Vercel each instance has
 * its own, so this is only a brake on careless floods. The real control is the
 * failure counter in the database.
 */
export function createRateLimiter({
  limit,
  windowMs,
  maxEntries = MAX_ENTRIES,
}: RateLimiterOptions): RateLimiter {
  const entries = new Map<string, { count: number; resetAt: number }>()
  return {
    take(key, now = Date.now()) {
      let entry = entries.get(key)
      if (!entry || entry.resetAt <= now) {
        // Delete first, so the key goes to the end of the insertion order
        entries.delete(key)
        if (entries.size >= maxEntries) {
          const oldest = entries.keys().next().value
          if (oldest !== undefined) entries.delete(oldest)
        }
        entry = { count: 0, resetAt: now + windowMs }
        entries.set(key, entry)
      }
      entry.count += 1
      const allowed = entry.count <= limit(key)
      return {
        allowed,
        // A refused key has time left in its window, so this is at least 1
        retryAfterSeconds: allowed
          ? 0
          : Math.ceil((entry.resetAt - now) / 1000),
      }
    },
    size: () => entries.size,
    clear: () => entries.clear(),
  }
}

/** The eight 16-bit groups of an IPv6 address */
function ipv6Groups(address: string): number[] {
  const withoutIpv4 = address.replace(
    /(\d+)\.(\d+)\.(\d+)\.(\d+)$/,
    (_match, a: string, b: string, c: string, d: string) =>
      `${((Number(a) << 8) | Number(b)).toString(16)}:${(
        (Number(c) << 8) |
        Number(d)
      ).toString(16)}`
  )
  const [head, tail] = withoutIpv4.split('::')
  const start = head ? head.split(':') : []
  const end = tail ? tail.split(':') : []
  const missing = Array(8 - start.length - end.length).fill('0') as string[]
  return [...start, ...missing, ...end].map((group) => parseInt(group, 16))
}

/**
 * The bucket for one address. An IPv6 customer usually holds a whole /64, so
 * keying by full address would hand an attacker 2^64 buckets. An IPv4-mapped
 * address is the IPv4 address. Anything unparsable returns null.
 */
export function normalizeClientIp(
  value: string | null | undefined
): string | null {
  const address = value?.trim() ?? ''
  const version = isIP(address)
  if (version === 4) return address
  if (version !== 6) return null
  const groups = ipv6Groups(address)
  const isMapped =
    groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff
  if (isMapped) {
    const [high, low] = [groups[6], groups[7]]
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`
}

/**
 * Where a request came from, or null when that cannot be known. A forwarded address
 * is believed only where something trustworthy wrote it: on Vercel x-real-ip, which
 * the platform overwrites; with TRUST_PROXY=1 the last x-forwarded-for hop, the one
 * the owner's own proxy added. x-real-ip is not read there, because a proxy that only
 * appends to x-forwarded-for passes a client's x-real-ip straight through.
 */
export function clientIp(
  headers: Headers,
  env: ServerEnv = getServerEnv()
): string | null {
  if (isVercel(env)) return normalizeClientIp(headers.get('x-real-ip'))
  if (!isProxyTrusted(env)) return null
  const lastHop = headers.get('x-forwarded-for')?.split(',').pop()
  return normalizeClientIp(lastHop)
}

/**
 * Who a request counts as. With no address to trust everybody shares one bucket,
 * because a client can send those headers with any value and walk around the limit.
 */
export function clientKey(
  headers: Headers,
  env: ServerEnv = getServerEnv()
): string {
  return clientIp(headers, env) ?? SHARED_KEY
}

const loginLimiter = createRateLimiter({
  limit: (key) => (key === SHARED_KEY ? SHARED_LIMIT : PER_CLIENT_LIMIT),
  windowMs: MINUTE_MS,
})

/**
 * Counts one login request before its body is read. A genuine device cookie gets a
 * bucket of its own, so that a flood of strange requests, which on a shared bucket
 * would shut everybody out, cannot keep a known browser from logging in.
 */
export function takeLoginAttempt(
  headers: Headers,
  env: ServerEnv = getServerEnv(),
  deviceToken?: string | null
): RateResult {
  const owner = deviceTokenOwner(deviceToken, { env })
  return loginLimiter.take(owner ? `device:${owner}` : clientKey(headers, env))
}

/** Forgets all counts, for tests */
export function resetLoginLimiter(): void {
  loginLimiter.clear()
}
