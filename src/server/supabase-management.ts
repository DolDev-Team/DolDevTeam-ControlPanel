import 'server-only'
import { isPlainObject } from '~/lib/objects'
import { resolveBaseFetch } from './db/supabase'
import type { Database } from './db/types'
import { getServerEnv, getSupabaseAccessToken } from './env'
import { readSettingSecret } from './repositories/settings'

/**
 * Supabase's Management API: what lets the panel run its own SQL and connect an app's
 * project without anyone opening the SQL Editor. It needs an access token of the
 * account. The query endpoint is still in Beta, so every caller also offers the SQL to
 * paste: `ManagementError` says which case it is.
 */

const API = 'https://api.supabase.com'
const TIMEOUT_MS = 60_000
const REF = /^[a-z0-9]{16,32}$/

/** Where the token saved on the System page lives in cp_settings */
export const ACCESS_TOKEN_SETTING = 'supabase-access-token'
/** The key this panel makes for itself in a project that has none */
const PANEL_KEY_NAME = 'dol_control_panel'

const ERRORS = {
  not_configured: {
    status: 409,
    message:
      'Chưa có access token Supabase. Thêm ở trang Hệ thống, hoặc sao chép SQL rồi chạy trong SQL Editor.',
  },
  auth: {
    status: 409,
    message:
      'Supabase từ chối access token: token sai hoặc đã hết hạn. Tạo token mới rồi lưu lại ở trang Hệ thống.',
  },
  permission: {
    status: 409,
    message:
      'Access token chưa đủ quyền cho việc này. Token cần quyền Database (Read and write), API keys, API key secrets và Projects.',
  },
  rate_limited: {
    status: 429,
    message: 'Supabase đang giới hạn số lần gọi. Hãy thử lại sau một phút.',
  },
  sql: {
    status: 422,
    message: 'Supabase không chạy được đoạn SQL này.',
  },
  not_found: {
    status: 404,
    message: 'Không tìm thấy project Supabase này trong tài khoản của token.',
  },
  unavailable: {
    status: 503,
    message:
      'Chưa gọi được Supabase. Hãy thử lại, hoặc sao chép SQL rồi chạy trong SQL Editor.',
  },
} as const

export type ManagementErrorCode = keyof typeof ERRORS

/** A refusal of the Management API, in words that never hold the token or a key */
export class ManagementError extends Error {
  readonly code: ManagementErrorCode
  readonly status: number

  constructor(code: ManagementErrorCode, detail?: string) {
    super(detail ? `${ERRORS[code].message} ${detail}` : ERRORS[code].message)
    this.name = 'ManagementError'
    this.code = code
    this.status = ERRORS[code].status
  }
}

export function isManagementError(error: unknown): error is ManagementError {
  return error instanceof ManagementError
}

/** The access token: from the environment first, then the one saved in the panel */
export async function managementToken(
  db: Database | null
): Promise<string | null> {
  const fromEnv = getSupabaseAccessToken(getServerEnv())
  if (fromEnv) return fromEnv
  return db ? readSettingSecret(db, ACCESS_TOKEN_SETTING) : null
}

/** The same, for a caller that cannot go on without one */
export async function requireManagementToken(
  db: Database | null
): Promise<string> {
  const token = await managementToken(db)
  if (!token) throw new ManagementError('not_configured')
  return token
}

/** The ref of a hosted project, from its URL. null for a local or custom address */
export function projectRefOf(url: string): string | null {
  try {
    const { hostname } = new URL(url)
    const [ref, ...rest] = hostname.split('.')
    return rest.join('.') === 'supabase.co' && REF.test(ref) ? ref : null
  } catch {
    return null
  }
}

const SQL_ERROR_MAX = 300

/** Only the first line of a Postgres error: enough to act on, without the SQL itself */
function sqlDetail(body: unknown): string | undefined {
  const message = isPlainObject(body) ? body.message : undefined
  if (typeof message !== 'string') return undefined
  return message.split('\n')[0].slice(0, SQL_ERROR_MAX)
}

/** One call to the API, with every failure turned into a ManagementError */
async function ask(
  token: string,
  path: string,
  { method = 'GET', body }: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<unknown> {
  let response: Response
  try {
    response = await resolveBaseFetch()(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ManagementError('unavailable')
  }
  let data: unknown = null
  try {
    data = await response.json()
  } catch {
    // An empty answer or a gateway's page; the status decides
  }
  if (response.ok) return data
  if (response.status === 401) throw new ManagementError('auth')
  if (response.status === 403) throw new ManagementError('permission')
  if (response.status === 404) throw new ManagementError('not_found')
  if (response.status === 429) throw new ManagementError('rate_limited')
  // Postgres refusals come back as 400 or 500 with its message
  const detail = path.endsWith('/database/query') ? sqlDetail(data) : undefined
  throw detail
    ? new ManagementError('sql', detail)
    : new ManagementError('unavailable')
}

function checkedRef(ref: string): string {
  if (!REF.test(ref)) throw new ManagementError('not_found')
  return ref
}

export interface ManagedProject {
  ref: string
  name: string
  region: string
  /** ACTIVE_HEALTHY when it can be used */
  status: string
  url: string
}

/** Every Supabase project the token can reach, by name */
export async function listManagedProjects(
  token: string
): Promise<ManagedProject[]> {
  const data = await ask(token, '/v1/projects')
  const rows: unknown[] = Array.isArray(data) ? data : []
  return rows
    .flatMap((row) => {
      if (!isPlainObject(row)) return []
      const ref = typeof row.ref === 'string' ? row.ref : row.id
      if (typeof ref !== 'string' || !REF.test(ref)) return []
      return [
        {
          ref,
          name: typeof row.name === 'string' ? row.name : ref,
          region: typeof row.region === 'string' ? row.region : '',
          status: typeof row.status === 'string' ? row.status : '',
          url: `https://${ref}.supabase.co`,
        },
      ]
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
}

/**
 * Runs SQL in a project as its owner and returns the rows of the last statement. All
 * statements of one call succeed together or not at all.
 */
export async function runSql(
  token: string,
  ref: string,
  sql: string,
  { readOnly = false }: { readOnly?: boolean } = {}
): Promise<Record<string, unknown>[]> {
  const data = await ask(
    token,
    `/v1/projects/${checkedRef(ref)}/database/query`,
    { method: 'POST', body: { query: sql, read_only: readOnly } }
  )
  return Array.isArray(data) ? data.filter(isPlainObject) : []
}

/** A usable secret key out of what the API lists: the panel's own first */
function pickSecretKey(data: unknown): string | null {
  const rows = (Array.isArray(data) ? data : []).filter(isPlainObject)
  const valueOf = (row?: Record<string, unknown>) =>
    typeof row?.api_key === 'string' && row.api_key ? row.api_key : null
  const secrets = rows.filter(({ type }) => type === 'secret')
  return (
    valueOf(secrets.find(({ name }) => name === PANEL_KEY_NAME)) ??
    valueOf(secrets.find((row) => valueOf(row) !== null)) ??
    null
  )
}

/**
 * The Secret key of a project, for its connection. Uses one that exists; a project
 * without any gets a new one named after this panel. The value goes straight into the
 * encrypted connection: never log it and never send it to a browser.
 */
export async function secretKeyOf(token: string, ref: string): Promise<string> {
  const path = `/v1/projects/${checkedRef(ref)}/api-keys?reveal=true`
  const existing = pickSecretKey(await ask(token, path))
  if (existing) return existing
  const created = await ask(token, path, {
    method: 'POST',
    body: {
      type: 'secret',
      name: PANEL_KEY_NAME,
      secret_jwt_template: { role: 'service_role' },
    },
  })
  const value = isPlainObject(created) ? created.api_key : null
  if (typeof value !== 'string' || !value) {
    throw new ManagementError('permission')
  }
  return value
}
