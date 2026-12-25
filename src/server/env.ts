import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fold } from '~/lib/fold'
import type { ServerEnv } from './db/types'

export type DatabaseState = 'unconfigured' | 'misconfigured' | 'ready'

/** Names and flags only. Nothing in here may ever hold a configured value */
export interface DatabaseConfig {
  state: DatabaseState
  /** Required variables that are not set */
  missing: string[]
  /** A publishable key, or a JWT whose role is not service_role */
  wrongKeyType: boolean
  /** SUPABASE_URL cannot be used as given */
  badUrl: boolean
}

export interface SupabaseConnection {
  /** The origin: a pasted /rest/v1 or trailing slash is gone */
  url: string
  key: string
  /** Legacy JWT keys also go in Authorization; sb_secret_ keys must not */
  isJwt: boolean
}

export interface EnvFileLint {
  exists: boolean
  readable: boolean
  /** Variables whose value has a `$` that is not written as `\$` */
  unescapedDollar: string[]
  /** Variables with an unquoted `#`, where the value silently ends */
  unquotedHash: string[]
  /** Variables in the file that did not reach the process: a parse failure */
  notLoaded: string[]
}

const BAD_SUPABASE_URL =
  'SUPABASE_URL must be https://<ref>.supabase.co (http only on localhost)'

/** Variables of the .env contract, for lint results and Hệ thống's checklist */
export const ENV_CONTRACT_NAMES = [
  'SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ACCESS_TOKEN',
  'APP_ENCRYPTION_KEY',
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'ADMIN_SESSION_SECRET',
  'TRUST_PROXY',
  'CRON_SECRET',
]

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1']
const SESSION_SECRET_MIN_LENGTH = 32

/** The live environment, for callers that pass it on */
export function getServerEnv(): ServerEnv {
  return process.env
}

/** A variable with surrounding space removed; a blank value counts as unset */
function readVar(env: ServerEnv, name: string): string | undefined {
  return env[name]?.trim() || undefined
}

/** The Supabase secret key under its current name or its legacy alias */
function readSupabaseKey(env: ServerEnv): string | undefined {
  return (
    readVar(env, 'SUPABASE_SECRET_KEY') ??
    readVar(env, 'SUPABASE_SERVICE_ROLE_KEY')
  )
}

/** True for localhost, 127.0.0.1 and ::1, with or without IPv6 brackets */
function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.includes(hostname.replace(/^\[|\]$/g, '').toLowerCase())
}

/** Reduces a pasted Supabase URL to its origin; https unless on localhost */
export function parseSupabaseUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error(BAD_SUPABASE_URL)
  }
  const allowed =
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && isLocalHost(url.hostname))
  if (!allowed || !url.hostname) throw new Error(BAD_SUPABASE_URL)
  return url.origin
}

/** Legacy Supabase keys are JWTs; sb_secret_ keys have no dots */
export function looksLikeJwt(key: string): boolean {
  return key.split('.').length === 3
}

/** The role claim of a JWT, or null when it cannot be decoded */
function decodeJwtRole(key: string): string | null {
  try {
    const payload = Buffer.from(key.split('.')[1], 'base64url').toString('utf8')
    const { role } = JSON.parse(payload) as { role?: unknown }
    return typeof role === 'string' ? role : null
  } catch {
    return null
  }
}

/** A key that cannot act as service_role: never shown, only flagged */
export function isWrongSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true
  return looksLikeJwt(key) && decodeJwtRole(key) !== 'service_role'
}

/** Everything the connection needs. Throws without echoing any value */
export function getSupabaseConnection(
  env: ServerEnv = process.env
): SupabaseConnection {
  const key = readSupabaseKey(env)
  if (!key || isWrongSupabaseKey(key)) {
    throw new Error('SUPABASE_SECRET_KEY must be a secret key')
  }
  return {
    url: parseSupabaseUrl(readVar(env, 'SUPABASE_URL') ?? ''),
    key,
    isJwt: looksLikeJwt(key),
  }
}

/**
 * Where the configuration stands: `unconfigured` means nothing is set yet,
 * `misconfigured` means something is missing or cannot be used.
 */
export function getDatabaseConfig(
  env: ServerEnv = process.env
): DatabaseConfig {
  const url = readVar(env, 'SUPABASE_URL')
  const key = readSupabaseKey(env)
  const missing = [
    ...(url ? [] : ['SUPABASE_URL']),
    ...(key ? [] : ['SUPABASE_SECRET_KEY']),
  ]
  let badUrl = false
  if (url) {
    try {
      parseSupabaseUrl(url)
    } catch {
      badUrl = true
    }
  }
  const wrongKeyType = Boolean(key && isWrongSupabaseKey(key))
  const broken = missing.length > 0 || badUrl || wrongKeyType
  return {
    state:
      missing.length === 2
        ? 'unconfigured'
        : broken
        ? 'misconfigured'
        : 'ready',
    missing,
    wrongKeyType,
    badUrl,
  }
}

const ENCRYPTION_KEY_BYTES = 32

export interface EncryptionKey {
  /** Names the key in stored text, and says nothing about its value */
  id: string
  bytes: Buffer
}

/** 32 random bytes written as base64, or as 64 hex digits */
function parseEncryptionKey(text: string): EncryptionKey | null {
  const bytes = /^[0-9a-f]{64}$/i.test(text)
    ? Buffer.from(text, 'hex')
    : Buffer.from(text, 'base64')
  if (bytes.length !== ENCRYPTION_KEY_BYTES) return null
  return {
    id: createHash('sha256').update(bytes).digest('hex').slice(0, 8),
    bytes,
  }
}

/**
 * The keys that protect stored secrets. APP_ENCRYPTION_KEY holds one, or several
 * separated by commas while changing keys: the first encrypts, all of them decrypt.
 * One unusable entry refuses the lot, rather than encrypt with the wrong one.
 */
export function getEncryptionKeys(
  env: ServerEnv = process.env
): EncryptionKey[] {
  const parts = (readVar(env, 'APP_ENCRYPTION_KEY') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const keys = parts.map(parseEncryptionKey)
  return keys.every((key): key is EncryptionKey => key !== null) ? keys : []
}

/** A value that only refers to something else, such as ${NAME} or %NAME% */
const WRAPPED_VALUE =
  /^(<.*>|\[.*\]|\{.*\}|\$\{.*\}|\$[A-Za-z_]\w*|%[A-Za-z_][\w-]*%)$/s

/**
 * What a template says, or someone filling one in types. These are long enough to
 * look for inside the text: a random secret holds one about once in a million.
 */
const TEMPLATE_WORDS = [
  'atleast',
  'changeit',
  'changeme',
  'changethis',
  'character',
  'default',
  'example',
  'fillin',
  'fillme',
  'generate',
  'matkhau',
  'passphrase',
  'passwd',
  'password',
  'placeholder',
  'replace',
  'sample',
  'secret',
]

/**
 * Too short to look for inside text, so these must stand alone as words. Only for a
 * password: in a generated secret, a run of letters between two digits can be one.
 */
const TEMPLATE_TOKENS = [
  'change',
  'chars',
  'demo',
  'dien',
  'fixme',
  'here',
  'nhap',
  'test',
  'todo',
  'your',
]

/** An account name no first password should contain, wherever it stands */
const PASSWORD_WORD = 'admin'

/** Rows of characters people run a finger along */
const SEQUENCES = [
  'abcdefghijklmnopqrstuvwxyz',
  '012345678901234567890',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
]

const MIN_DISTINCT_CHARACTERS = 5
const REPEATED_UNIT = /^(.{1,16})\1+$/su

/** How a sequence must run to count: longer in a secret, which is random anyway */
const PASSWORD_RUN = 6
const SECRET_RUN = 10

const LOOK_ALIKES: Record<string, string> = {
  '@': 'a',
  $: 's',
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '5': 's',
  '7': 't',
}

/** Whether a lower-case text holds a run of a sequence, in either direction */
function hasSequentialRun(text: string, length: number): boolean {
  return SEQUENCES.some((sequence) => {
    const backwards = Array.from(sequence).reverse().join('')
    return [sequence, backwards].some((row) => {
      for (let start = 0; start + length <= row.length; start += 1) {
        if (text.includes(row.slice(start, start + length))) return true
      }
      return false
    })
  })
}

/** Checks both kinds of value share: templates, repeats and too few characters */
function looksLikeTemplate(value: string, foldedText: string): boolean {
  const plain = foldedText.replace(/[^a-z0-9]/g, '')
  return (
    WRAPPED_VALUE.test(value) ||
    new Set(value).size < MIN_DISTINCT_CHARACTERS ||
    REPEATED_UNIT.test(value) ||
    TEMPLATE_WORDS.some((word) => plain.includes(word))
  )
}

/** Whether the words of a text, split at anything but a letter, hold a template's */
function hasTemplateToken(foldedText: string): boolean {
  return foldedText
    .split(/[^a-z]+/)
    .some((token) => TEMPLATE_TOKENS.includes(token))
}

/**
 * True for an ADMIN_PASSWORD nobody should accept: a template left as it was, a word
 * from one, or something that takes no guessing. Until the first login this
 * value is all that stands between a stranger and owner access, so a passphrase
 * that merely resembles a template is refused too; the setup guide says why.
 */
export function isPlaceholderPassword(value: string): boolean {
  const trimmed = value.trim()
  const folded = fold(trimmed)
  const lookAlike = folded.replace(
    /[@$01357]/g,
    (character) => LOOK_ALIKES[character]
  )
  return (
    looksLikeTemplate(trimmed, folded) ||
    looksLikeTemplate(trimmed, lookAlike) ||
    hasTemplateToken(folded) ||
    lookAlike.replace(/[^a-z0-9]/g, '').includes(PASSWORD_WORD) ||
    /^\d+$/.test(trimmed) ||
    hasSequentialRun(folded, PASSWORD_RUN)
  )
}

/** True for an ADMIN_SESSION_SECRET copied from a template rather than generated */
export function isPlaceholderSecret(value: string): boolean {
  const folded = fold(value)
  return (
    looksLikeTemplate(value, folded) || hasSequentialRun(folded, SECRET_RUN)
  )
}

/** Keeps the derived secret apart from any other use of the same key */
const SESSION_SECRET_LABEL = 'dol-control-panel-session-v1'

/** Whether the session secret comes from the Supabase secret key */
export function derivesSessionSecret(env: ServerEnv = process.env): boolean {
  return !readVar(env, 'ADMIN_SESSION_SECRET')
}

/**
 * A secret made from the Supabase secret key. That key already gives full access to
 * the accounts, so signing with it opens nothing new, and replacing a leaked key ends
 * every session made with the old one. One-way: a cookie does not reveal the key.
 */
function deriveSessionSecret(env: ServerEnv): string | null {
  const key = readSupabaseKey(env)
  if (!key || isWrongSupabaseKey(key)) return null
  return createHmac('sha256', key).update(SESSION_SECRET_LABEL).digest('hex')
}

/**
 * The session signing secret, or null when there is none to use: admin disabled.
 * ADMIN_SESSION_SECRET wins while it is set, and a short or template value is refused
 * rather than replaced. Anyone who knows it can sign a session for an account id.
 */
export function getSessionSecret(env: ServerEnv = process.env): string | null {
  if (derivesSessionSecret(env)) return deriveSessionSecret(env)
  const secret = readVar(env, 'ADMIN_SESSION_SECRET')
  return secret &&
    secret.length >= SESSION_SECRET_MIN_LENGTH &&
    !isPlaceholderSecret(secret)
    ? secret
    : null
}

/** First-owner credentials. The password is kept exactly as configured */
export function getBootstrapCredentials(env: ServerEnv = process.env): {
  email: string | null
  password: string | null
} {
  return {
    email: readVar(env, 'ADMIN_EMAIL')?.toLowerCase() ?? null,
    password: readVar(env, 'ADMIN_PASSWORD')
      ? env.ADMIN_PASSWORD ?? null
      : null,
  }
}

/** TRUST_PROXY=1: x-forwarded headers come from the owner's own proxy */
export function isProxyTrusted(env: ServerEnv = process.env): boolean {
  return readVar(env, 'TRUST_PROXY') === '1'
}

/** The bearer token of scheduled tasks, or null when not configured */
export function getCronSecret(env: ServerEnv = process.env): string | null {
  return readVar(env, 'CRON_SECRET') ?? null
}

/**
 * The Supabase access token that lets the panel run its own SQL, or null. One saved on
 * the System page is used when this is not set.
 */
export function getSupabaseAccessToken(
  env: ServerEnv = process.env
): string | null {
  return readVar(env, 'SUPABASE_ACCESS_TOKEN') ?? null
}

/** True when running on Vercel */
export function isVercel(env: ServerEnv = process.env): boolean {
  return Boolean(env.VERCEL)
}

/** True for a production build and under `next start`: secure cookies apply */
export function isProduction(env: ServerEnv = process.env): boolean {
  return env.NODE_ENV === 'production'
}

/** True under `next dev`: the only place a full error may reach the log */
export function isDevelopment(env: ServerEnv = process.env): boolean {
  return env.NODE_ENV === 'development'
}

/** Which contract variables are set. Names and yes or no, never a value */
export function getEnvChecklist(
  env: ServerEnv = process.env
): { name: string; set: boolean }[] {
  return ENV_CONTRACT_NAMES.map((name) => ({
    name,
    set: Boolean(readVar(env, name)),
  }))
}

/**
 * A `$` the loader takes as the start of a variable, in or out of quotes. Measured on
 * @next/env 16.4.5: `$` before a word character or `{` cuts the value there, also
 * after more `$`. Before anything else, and at the end, it stays a plain `$`.
 */
const MISREAD_DOLLAR = /(^|[^\\])\$+(?=[\w{])/

/** Finds where a quoted value ends, honouring backslash escapes */
function findClosingQuote(text: string, quote: string): number {
  for (let index = 1; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1
    else if (text[index] === quote) return index
  }
  return -1
}

/**
 * Development helper for the setup guide: finds .env lines the loader misreads.
 * It returns variable names only, and in production nothing at all.
 */
export function lintEnvFile(
  cwd: string = process.cwd(),
  env: ServerEnv = process.env
): EnvFileLint {
  const lint: EnvFileLint = {
    exists: false,
    readable: false,
    unescapedDollar: [],
    unquotedHash: [],
    notLoaded: [],
  }
  // The literal lets a production build drop the read below. Otherwise the build
  // traces .env as a file the server needs, and copies it into the deployment
  if (process.env.NODE_ENV === 'production' || env.NODE_ENV === 'production') {
    return lint
  }
  let content: string
  try {
    content = readFileSync(join(cwd, '.env'), 'utf8')
  } catch (error) {
    lint.exists = (error as NodeJS.ErrnoException).code !== 'ENOENT'
    return lint
  }
  lint.exists = true
  lint.readable = true

  const lines = content.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(
      /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=(.*)$/
    )
    if (!match) continue
    const [, name, rawValue] = match
    const value = rawValue.trimStart()
    let inspected = value
    const quote = /^["'`]/.test(value) ? value[0] : null
    if (quote) {
      // A quoted value may span lines
      while (
        findClosingQuote(inspected, quote) === -1 &&
        index + 1 < lines.length
      ) {
        index += 1
        inspected += `\n${lines[index]}`
      }
    } else {
      inspected = value.split(/\s#/)[0]
      if (/^#|\S#/.test(rawValue.split(/\s#/)[0])) lint.unquotedHash.push(name)
    }
    if (MISREAD_DOLLAR.test(inspected)) lint.unescapedDollar.push(name)
    if (env[name] === undefined) lint.notLoaded.push(name)
  }
  return lint
}
