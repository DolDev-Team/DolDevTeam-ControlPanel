import 'server-only'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { Access } from '~/lib/permissions'
import type { Database, ServerEnv } from '../db/types'
import { getServerEnv, getSessionSecret, isProduction } from '../env'
import { findOperator } from '../repositories/operators'
import type { Operator } from '../repositories/operators'
import { loadAccess } from '../repositories/roles'

const HOUR_SECONDS = 3600
const DAY_SECONDS = 24 * HOUR_SECONDS

const SESSION_TTL = 12 * HOUR_SECONDS
const REMEMBER_TTL = 30 * DAY_SECONDS
const DEVICE_TTL = 180 * DAY_SECONDS

const SESSION_COOKIE = 'dol_panel_session'
const DEVICE_COOKIE = 'dol_panel_device'

/** Only login, which is under this path, needs to see the device cookie */
const DEVICE_COOKIE_PATH = '/api/admin/auth'

/** Far larger than any token this code signs; no HMAC over longer input */
const TOKEN_MAX_LENGTH = 1024

/**
 * What the rest of the app knows about the person signed in. Nothing in it is secret:
 * the shell hands it to the browser, which hides what `access` does not allow.
 */
export interface AdminSession {
  id: string
  email: string
  name: string
  isOwner: boolean
  /** The names of this person's roles, for the account menu */
  roleNames: string[]
  access: Access
  mustChangePassword: boolean
}

/** The signed content of the session cookie, with times in seconds */
export interface SessionPayload {
  sub: string
  ver: number
  iat: number
  exp: number
}

export interface CookieSpec {
  name: string
  value: string
  httpOnly: boolean
  secure: boolean
  sameSite: 'lax'
  path: string
  maxAge: number
}

interface TokenOptions {
  now?: number
  env?: ServerEnv
}

/** The current time in whole seconds */
function nowSeconds(now: number = Date.now()): number {
  return Math.floor(now / 1000)
}

/** The base64url HMAC of a labelled string. The label keeps token kinds apart */
function sign(label: string, content: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`${label}.${content}`)
    .digest('base64url')
}

/** Compares as text, so a signature with altered padding bits does not pass */
function signatureMatches(expected: string, given: string): boolean {
  const left = Buffer.from(expected)
  const right = Buffer.from(given)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** Equality of two secrets of any length, taking the same time for all of them */
export function secretsEqual(left: string, right: string): boolean {
  return timingSafeEqual(
    createHash('sha256').update(left).digest(),
    createHash('sha256').update(right).digest()
  )
}

/** Splits `payload.signature`, refusing anything else before any work is done */
function splitToken(token: string): [string, string] | null {
  if (token.length > TOKEN_MAX_LENGTH) return null
  const parts = token.split('.')
  return parts.length === 2 ? [parts[0], parts[1]] : null
}

/** Decodes a payload whose signature has already been checked */
function decodePayload(encoded: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    )
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** Encodes a payload for signing */
function encodePayload(payload: object): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

/** `__Host-` makes the browser insist on Secure, Path=/ and no Domain */
export function getSessionCookieName(env: ServerEnv = getServerEnv()): string {
  return isProduction(env) ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE
}

/** The device cookie's name, which is the same everywhere */
export function getDeviceCookieName(): string {
  return DEVICE_COOKIE
}

/** Signs a session for this version of the account */
export function createSessionToken(
  user: Pick<Operator, 'id' | 'sessionVersion'>,
  {
    remember = false,
    expiresAt,
    now,
    env = getServerEnv(),
  }: TokenOptions & { remember?: boolean; expiresAt?: number } = {}
): { token: string; payload: SessionPayload } {
  const secret = getSessionSecret(env)
  if (!secret) throw new Error('ADMIN_SESSION_SECRET is not usable')
  const iat = nowSeconds(now)
  const payload: SessionPayload = {
    sub: user.id,
    ver: user.sessionVersion,
    iat,
    exp: expiresAt ?? iat + (remember ? REMEMBER_TTL : SESSION_TTL),
  }
  const encoded = encodePayload(payload)
  return {
    token: `${encoded}.${sign('session', encoded, secret)}`,
    payload,
  }
}

/** Whether a decoded value has exactly the shape this code signs */
function isSessionPayload(
  value: Record<string, unknown>
): value is Record<string, unknown> & SessionPayload {
  return (
    typeof value.sub === 'string' &&
    value.sub.length > 0 &&
    Number.isInteger(value.ver) &&
    Number.isInteger(value.iat) &&
    Number.isInteger(value.exp)
  )
}

/**
 * Checks a session token, in this order: the signature over the raw string, then
 * JSON.parse, so nothing an attacker wrote is parsed. Null for anything wrong.
 */
export function verifySessionToken(
  token: string,
  { now, env = getServerEnv() }: TokenOptions = {}
): SessionPayload | null {
  const secret = getSessionSecret(env)
  const parts = splitToken(token)
  if (!secret || !parts) return null
  const [encoded, signature] = parts
  if (!signatureMatches(sign('session', encoded, secret), signature)) {
    return null
  }
  const payload = decodePayload(encoded)
  if (!payload || !isSessionPayload(payload)) return null
  return payload.exp > nowSeconds(now)
    ? {
        sub: payload.sub,
        ver: payload.ver,
        iat: payload.iat,
        exp: payload.exp,
      }
    : null
}

/** Stands for a password without revealing anything about it */
function passwordFingerprint(passwordHash: string, secret: string): string {
  return sign('device-password', passwordHash, secret)
}

/**
 * Marks a browser as one this account has logged in from. It is bound to the
 * password, not the session version, so logging out keeps it and changing the
 * password ends it. Its signature does not depend on the password, so the
 * rate limiter can tell a genuine one before any database read.
 */
export function createDeviceToken(
  user: { id: string; passwordHash: string },
  { now, env = getServerEnv() }: TokenOptions = {}
): string {
  const secret = getSessionSecret(env)
  if (!secret) throw new Error('ADMIN_SESSION_SECRET is not usable')
  const encoded = encodePayload({
    sub: user.id,
    exp: nowSeconds(now) + DEVICE_TTL,
    pw: passwordFingerprint(user.passwordHash, secret),
  })
  return `${encoded}.${sign('device', encoded, secret)}`
}

/** The content of a device token this server signed, if it has not expired */
function readDeviceToken(
  token: string | null | undefined,
  secret: string | null,
  now: number | undefined
): Record<string, unknown> | null {
  const parts = token ? splitToken(token) : null
  if (!secret || !parts) return null
  const [encoded, signature] = parts
  if (!signatureMatches(sign('device', encoded, secret), signature)) {
    return null
  }
  const payload = decodePayload(encoded)
  return payload &&
    Number.isInteger(payload.exp) &&
    (payload.exp as number) > nowSeconds(now)
    ? payload
    : null
}

/** True only for an unexpired device token of this account and this password */
export function verifyDeviceToken(
  token: string | null | undefined,
  user: { id: string; passwordHash: string },
  { now, env = getServerEnv() }: TokenOptions = {}
): boolean {
  const secret = getSessionSecret(env)
  const payload = readDeviceToken(token, secret, now)
  return (
    payload !== null &&
    secret !== null &&
    payload.sub === user.id &&
    typeof payload.pw === 'string' &&
    signatureMatches(passwordFingerprint(user.passwordHash, secret), payload.pw)
  )
}

/**
 * Whose browser a device token marks, without the database. It does not say the
 * password is still the same, only that this server signed it for someone once,
 * which a stranger flooding the login route cannot fake.
 */
export function deviceTokenOwner(
  token: string | null | undefined,
  { now, env = getServerEnv() }: TokenOptions = {}
): string | null {
  const payload = readDeviceToken(token, getSessionSecret(env), now)
  return typeof payload?.sub === 'string' ? payload.sub : null
}

/** The attributes both cookies share */
function baseCookie(env: ServerEnv) {
  return {
    httpOnly: true,
    secure: isProduction(env),
    sameSite: 'lax' as const,
  }
}

/** The session cookie for a signed token, ending when the token does */
export function sessionCookie(
  { token, payload }: { token: string; payload: SessionPayload },
  { now, env = getServerEnv() }: TokenOptions = {}
): CookieSpec {
  return {
    ...baseCookie(env),
    name: getSessionCookieName(env),
    value: token,
    path: '/',
    maxAge: Math.max(0, payload.exp - nowSeconds(now)),
  }
}

/** Tells the browser to forget the session */
export function clearedSessionCookie(
  env: ServerEnv = getServerEnv()
): CookieSpec {
  return {
    ...baseCookie(env),
    name: getSessionCookieName(env),
    value: '',
    path: '/',
    maxAge: 0,
  }
}

/** The device cookie for a signed token */
export function deviceCookie(
  token: string,
  env: ServerEnv = getServerEnv()
): CookieSpec {
  return {
    ...baseCookie(env),
    name: DEVICE_COOKIE,
    value: token,
    path: DEVICE_COOKIE_PATH,
    maxAge: DEVICE_TTL,
  }
}

/**
 * The account as the Người vận hành page and the Tài khoản form show it. Counters and
 * the session version stay on the server.
 */
export function toOperatorView(user: Operator) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    isOwner: user.isOwner,
    mustChangePassword: user.mustChangePassword,
    isActive: user.isActive,
    lockedUntil: user.lockedUntil ?? null,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

export type OperatorView = ReturnType<typeof toOperatorView>

export interface LoadedSession {
  admin: AdminSession
  payload: SessionPayload
}

/**
 * Turns a cookie value into a signed-in admin. The account is read on every call
 * because the token alone cannot know about logout, deactivation or a new password,
 * and so are the roles: taking one away works from the next click. The hash is not
 * loaded. A database failure throws.
 */
export async function loadSession(
  db: Database,
  token: string | null | undefined,
  options: TokenOptions = {}
): Promise<LoadedSession | null> {
  const payload = token ? verifySessionToken(token, options) : null
  if (!payload) return null
  const user = await findOperator(db, payload.sub)
  if (!user || !user.isActive || user.sessionVersion !== payload.ver) {
    return null
  }
  const { access, roleNames } = await loadAccess(db, user)
  return {
    admin: {
      id: user.id,
      email: user.email,
      name: user.name,
      isOwner: user.isOwner,
      roleNames,
      access,
      mustChangePassword: user.mustChangePassword,
    },
    payload,
  }
}

const CONTROL_OR_BACKSLASH = /[\u0000-\u001f\u007f\\]/
/** Only used to resolve a `next=` value; never requested */
const RESOLVE_BASE = 'https://admin.invalid'

/**
 * A `next=` value safe to redirect to after login: a path inside the admin, or
 * the dashboard. It is judged after URL normalisation, because `/admin/../x` leaves
 * the admin once a browser resolves it, and anything else (`//x`, `/\x` or a full
 * URL) could leave the site. What comes back is the normalised form: percent-encoded,
 * so a character outside Latin-1 cannot break the Location header. The login page
 * itself is refused, since it would only come back here.
 */
export function safeAdminPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || CONTROL_OR_BACKSLASH.test(value)) {
    return '/admin'
  }
  try {
    const url = new URL(value, RESOLVE_BASE)
    return url.origin === RESOLVE_BASE &&
      /^\/admin(?:\/|$)/.test(url.pathname) &&
      !/^\/admin\/login(?:\/|$)/.test(url.pathname)
      ? `${url.pathname}${url.search}${url.hash}`
      : '/admin'
  } catch {
    return '/admin'
  }
}
