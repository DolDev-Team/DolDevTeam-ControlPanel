import 'server-only'
import { getUsableBootstrap } from './auth/login'
import { connectionFingerprint, getDb } from './db'
import { isDbError } from './db/errors'
import type { DbErrorAdvice } from './db/errors'
import {
  LATEST_SCHEMA_VERSION,
  getSchemaVersion,
  migrationSql,
  pendingMigrations,
} from './db/migrations'
import type { Database, ServerEnv } from './db/types'
import {
  ENV_CONTRACT_NAMES,
  getBootstrapCredentials,
  getDatabaseConfig,
  getServerEnv,
  derivesSessionSecret,
  getSessionSecret,
  getSupabaseAccessToken,
  isVercel,
  lintEnvFile,
} from './env'
import type { EnvFileLint } from './env'
import { findSetting, readSettingSecret } from './repositories/settings'
import { canStoreSecrets } from './secrets'
import {
  ACCESS_TOKEN_SETTING,
  managementToken,
  projectRefOf,
  runSql,
} from './supabase-management'

export type SetupState =
  | 'env_file_unreadable'
  | 'not_configured'
  | 'missing_vars'
  | 'wrong_key_type'
  | 'bad_url'
  | 'unreachable'
  | 'auth'
  | 'permission'
  | 'missing_schema'
  | 'schema_behind'
  | 'no_admin'
  | 'ready'

export interface SetupStep {
  title: string
  /** The one next action for this state, quoting the dashboard's English labels */
  action: string
}

/**
 * One title and one next action per state. Never values, never raw errors:
 * this text is safe for anyone who can open the login page in development.
 */
export const SETUP_STEPS: Record<SetupState, SetupStep> = {
  env_file_unreadable: {
    title: 'Không đọc được tệp .env',
    action:
      'Tệp .env không phân tích được, hãy tìm ký tự $: viết $ thành \\$, đặt giá trị có # trong dấu ngoặc kép.',
  },
  not_configured: {
    title: 'Chưa kết nối Supabase',
    action:
      'Tạo tệp .env từ .env.example, rồi điền SUPABASE_URL và SUPABASE_SECRET_KEY lấy trong dashboard của Supabase.',
  },
  missing_vars: {
    title: 'Còn thiếu biến môi trường',
    action:
      'Thêm các biến còn thiếu vào .env rồi tải lại trang này. Khoá Supabase nằm ở Settings > API Keys. ADMIN_SESSION_SECRET có thể bỏ trống: hệ thống tự tạo từ Secret key.',
  },
  wrong_key_type: {
    title: 'Đang dùng khoá công khai',
    action:
      'Dùng Secret key trong Settings > API Keys cho SUPABASE_SECRET_KEY, không dùng publishable key trong Connect.',
  },
  bad_url: {
    title: 'Địa chỉ Supabase không hợp lệ',
    action: 'SUPABASE_URL phải có dạng https://<ref>.supabase.co.',
  },
  unreachable: {
    title: 'Chưa kết nối được cơ sở dữ liệu',
    action:
      'Dự án Supabase gói Free có thể đang tạm dừng: mở dashboard và bấm Resume project. Sau đó tải lại trang này.',
  },
  auth: {
    title: 'Supabase từ chối khoá',
    action: 'Lấy lại Secret key trong Settings > API Keys.',
  },
  permission: {
    title: 'Thiếu quyền trên các bảng',
    action:
      'Chạy lại đoạn SQL bên dưới trong SQL Editor > Run. Khoá của bạn không sai, vai trò service_role chỉ chưa được cấp quyền.',
  },
  missing_schema: {
    title: 'Chưa có các bảng dữ liệu',
    action:
      'Mở SQL Editor, dán đoạn SQL bên dưới rồi bấm Run. Nếu .env có SUPABASE_ACCESS_TOKEN thì chỉ cần chạy bun run db migrate.',
  },
  schema_behind: {
    title: 'Cần cập nhật cấu trúc dữ liệu',
    action:
      'Mở SQL Editor, dán đoạn SQL bên dưới rồi bấm Run. Nếu .env có SUPABASE_ACCESS_TOKEN thì chỉ cần chạy bun run db migrate.',
  },
  no_admin: {
    title: 'Chưa có chủ sở hữu',
    action:
      'Đặt ADMIN_EMAIL và ADMIN_PASSWORD (ít nhất 12 ký tự, không dùng chữ mẫu như password, admin hay mật khẩu, không dùng dãy số) rồi đăng nhập lần đầu bằng chính hai giá trị đó.',
  },
  ready: {
    title: 'Sẵn sàng',
    action: 'Đăng nhập để bắt đầu.',
  },
}

const CACHE_MS = 10_000

export interface PanelStatus {
  state: SetupState
  /** Names of variables that are not set or cannot be used */
  missing: string[]
  /** Names on .env lines the loader reads wrong; development only */
  envWarnings: string[]
  /** A fixed next step from the database layer, such as enabling the Data API */
  advice: DbErrorAdvice | null
  /** null when it could not be read */
  schemaVersion: number | null
  latestSchemaVersion: number
  pendingVersions: number[]
  /** One round trip to the database, in milliseconds */
  latencyMs: number | null
  /** null when the database could not be asked */
  adminCount: number | null
  /** APP_ENCRYPTION_KEY is usable, so connections can keep their secrets */
  canStoreSecrets: boolean
  /** ADMIN_EMAIL and ADMIN_PASSWORD are usable, so a first login can create an owner */
  bootstrapConfigured: boolean
  /** Hệ thống warns about this once an owner exists */
  adminPasswordStillSet: boolean
  checkedAt: string
}

export interface StatusOptions {
  env?: ServerEnv
  cwd?: string
  openDb?: () => Promise<Database>
  /** Measures latency; injected by tests so they do not depend on the clock */
  now?: () => number
}

/** Names on .env lines that do not load as written */
function envFileWarnings(lint: EnvFileLint): string[] {
  const names = [...lint.unescapedDollar, ...lint.unquotedHash]
  return Array.from(new Set(names)).filter((name) =>
    ENV_CONTRACT_NAMES.includes(name)
  )
}

/** The loader dropped the file, so every name in it reads as unset */
function isEnvFileBroken(lint: EnvFileLint): boolean {
  return (lint.exists && !lint.readable) || lint.notLoaded.length > 0
}

const STATE_BY_DB_ERROR = {
  connection: 'unreachable',
  auth: 'auth',
  permission: 'permission',
  missing_schema: 'missing_schema',
  schema_behind: 'schema_behind',
  unique_violation: 'unreachable',
  unknown: 'unreachable',
} as const

/** Asks the database what it can tell, and maps any failure to a state */
async function probeDatabase(
  db: Database,
  now: () => number
): Promise<
  Pick<
    PanelStatus,
    | 'state'
    | 'advice'
    | 'schemaVersion'
    | 'pendingVersions'
    | 'latencyMs'
    | 'adminCount'
  >
> {
  const result = {
    state: 'ready' as SetupState,
    advice: null as DbErrorAdvice | null,
    schemaVersion: null as number | null,
    pendingVersions: [] as number[],
    latencyMs: null as number | null,
    adminCount: null as number | null,
  }
  try {
    const start = now()
    await db.ping()
    result.latencyMs = Math.round(now() - start)
    const version = await getSchemaVersion(db)
    result.schemaVersion = version
    result.pendingVersions = pendingMigrations(version).map(
      (migration) => migration.version
    )
    if (version === 0) return { ...result, state: 'missing_schema' }
    if (result.pendingVersions.length > 0) {
      return { ...result, state: 'schema_behind' }
    }
    result.adminCount = await db.count('operators')
    return result.adminCount === 0 ? { ...result, state: 'no_admin' } : result
  } catch (error) {
    if (!isDbError(error)) return { ...result, state: 'unreachable' }
    return {
      ...result,
      state: STATE_BY_DB_ERROR[error.code],
      advice: error.advice ?? null,
    }
  }
}

/**
 * Works out where setup stands, in the order someone meets the problems: the file,
 * then the variables and their values, then the database itself. Reports
 * state and names only. It never throws, so a login page can always render.
 */
export async function checkPanelStatus({
  env = getServerEnv(),
  cwd,
  openDb = getDb,
  now = () => performance.now(),
}: StatusOptions = {}): Promise<PanelStatus> {
  const lint = lintEnvFile(cwd, env)
  const envWarnings = envFileWarnings(lint)
  const config = getDatabaseConfig(env)
  const bootstrap = getBootstrapCredentials(env)
  const bootstrapConfigured = getUsableBootstrap(env) !== null
  const base: PanelStatus = {
    state: 'ready',
    missing: config.missing,
    envWarnings,
    advice: null,
    schemaVersion: null,
    latestSchemaVersion: LATEST_SCHEMA_VERSION,
    pendingVersions: [],
    latencyMs: null,
    canStoreSecrets: canStoreSecrets(env),
    adminCount: null,
    bootstrapConfigured,
    adminPasswordStillSet: false,
    checkedAt: new Date().toISOString(),
  }
  /** A wrong value next to a line the loader misread: the line is the real cause */
  const finish = (status: PanelStatus): PanelStatus =>
    status.state !== 'ready' && envWarnings.length > 0
      ? { ...status, state: 'env_file_unreadable' }
      : status

  if (isEnvFileBroken(lint)) return { ...base, state: 'env_file_unreadable' }
  if (config.state === 'unconfigured') {
    return finish({ ...base, state: 'not_configured' })
  }
  const missing = [...config.missing]
  // One made from the Supabase key needs only that key, which has checks of its own
  if (!derivesSessionSecret(env) && !getSessionSecret(env)) {
    missing.push('ADMIN_SESSION_SECRET')
  }
  if (missing.length > 0) {
    return finish({ ...base, missing, state: 'missing_vars' })
  }
  if (config.wrongKeyType) return finish({ ...base, state: 'wrong_key_type' })
  if (config.badUrl) return finish({ ...base, state: 'bad_url' })

  let db: Database
  try {
    db = await openDb()
  } catch (error) {
    return finish({
      ...base,
      state: isDbError(error) ? STATE_BY_DB_ERROR[error.code] : 'unreachable',
    })
  }
  const probe = await probeDatabase(db, now)
  return finish({
    ...base,
    ...probe,
    adminPasswordStillSet: Boolean(bootstrap.password && probe.adminCount),
  })
}

interface CachedStatus {
  key: string
  at: number
  status: Promise<PanelStatus>
}

const CACHE_KEY = Symbol.for('dol.panel.status')

/** The status slot, on globalThis so dev reloads and bundles share one */
const statusCache = globalThis as unknown as Record<
  symbol,
  CachedStatus | undefined
>

/**
 * Changes when the configuration does, values included, so a fix shows up on the
 * next reload. The values go in only as a hash.
 */
function configFingerprint(env: ServerEnv): string {
  return JSON.stringify([
    getDatabaseConfig(env),
    connectionFingerprint(env),
    Boolean(getSessionSecret(env)),
    Boolean(getBootstrapCredentials(env).email),
    canStoreSecrets(env),
  ])
}

/** Runs the check and keeps its answer for whoever asks in the next 10 seconds */
function refreshPanelStatus(key: string): Promise<PanelStatus> {
  const status = checkPanelStatus()
  statusCache[CACHE_KEY] = { key, at: Date.now(), status }
  return status
}

/**
 * A cached answer as someone signed in may read it. Their session proves an admin
 * exists, so 'no admin' can only be out of date: the first login may have run in another process, which cannot clear this one's cache. Signed-in pages
 * are not open to anyone, so asking the database again costs nothing to defend.
 */
async function statusForSession(
  cached: CachedStatus,
  key: string
): Promise<PanelStatus> {
  const status = await cached.status
  if (status.state !== 'no_admin') return status
  const current = statusCache[CACHE_KEY]
  // The layout and the page ask together, and need only one new check between them
  return current && current !== cached
    ? current.status
    : refreshPanelStatus(key)
}

export interface PanelStatusOptions {
  /** The caller has checked a session, which rules out a panel with no admin */
  signedIn?: boolean
}

/**
 * The status, checked at most every 10 seconds, because the login page is open to
 * anyone and each check is a database round trip. Re-checking is a page
 * reload; there is deliberately no anonymous API for it.
 */
export function getPanelStatus({
  signedIn = false,
}: PanelStatusOptions = {}): Promise<PanelStatus> {
  const key = configFingerprint(getServerEnv())
  const cached = statusCache[CACHE_KEY]
  if (!cached || cached.key !== key || Date.now() - cached.at >= CACHE_MS) {
    return refreshPanelStatus(key)
  }
  return signedIn ? statusForSession(cached, key) : cached.status
}

/**
 * Forgets the cached status, so the next read checks again. For anything that just
 * changed the answer in this process: the first owner, a new account, and tests.
 */
export function clearPanelStatusCache(): void {
  statusCache[CACHE_KEY] = undefined
}

/** The ref of the panel's own project. null when Supabase does not host it */
export function panelProjectRef(
  env: ServerEnv = getServerEnv()
): string | null {
  return projectRefOf(env.SUPABASE_URL ?? '')
}

const RELOAD_TRIES = 6
const RELOAD_WAIT_MS = 500

/**
 * Repeats a call while PostgREST still answers from the schema it knew before the SQL
 * ran. It hears about the change from a notice, a moment after the SQL is done.
 */
export async function afterSchemaReload<T>(
  run: () => Promise<T>,
  isReady: (value: T) => boolean = () => true
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const isLast = attempt === RELOAD_TRIES
    try {
      const value = await run()
      if (isLast || isReady(value)) return value
    } catch (error) {
      const isStale = isDbError(error) && error.code === 'missing_schema'
      if (isLast || !isStale) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, RELOAD_WAIT_MS))
  }
}

export interface MigrationResult {
  before: number
  /** As the database reports it afterwards, not as it should be */
  after: number
}

/**
 * Runs the SQL the panel's own database still needs, with a token of its account, and
 * reads the version again. Nothing runs when nothing is pending.
 */
export async function migratePanel(
  db: Database,
  token: string,
  ref: string
): Promise<MigrationResult> {
  const before = await getSchemaVersion(db)
  if (pendingMigrations(before).length === 0) return { before, after: before }
  await runSql(token, ref, migrationSql(before))
  const after = await afterSchemaReload(
    () => getSchemaVersion(db),
    (version) => pendingMigrations(version).length === 0
  )
  clearPanelStatusCache()
  return { before, after }
}

/** What the button that runs the pending SQL has to ask for */
export interface MigrateAccess {
  /** The panel has a token, so nobody has to paste one */
  hasToken: boolean
  /** A pasted token can be encrypted and kept */
  canRemember: boolean
}

/**
 * How the pending SQL can run from here. null when it cannot, because the project is
 * not hosted by Supabase: then only the SQL to copy is left.
 */
export async function loadMigrateAccess(
  status: PanelStatus
): Promise<MigrateAccess | null> {
  if (!panelProjectRef()) return null
  const canRemember = status.canStoreSecrets
  try {
    const token = await managementToken(await getDb())
    return { hasToken: token !== null, canRemember }
  } catch (error) {
    // The banner must still show: it then asks for a token
    if (!isDbError(error)) throw error
    return { hasToken: false, canRemember }
  }
}

/** Where the access token comes from, for the System page. Never the token itself */
export interface AccessTokenStatus {
  /** SUPABASE_ACCESS_TOKEN is set, and wins over a saved one */
  fromEnvironment: boolean
  saved: {
    hint: string | null
    updatedAt: string
    updatedBy: string | null
    /** False when APP_ENCRYPTION_KEY changed since it was saved */
    readable: boolean
  } | null
}

export async function loadAccessTokenStatus(
  db: Database,
  env: ServerEnv = getServerEnv()
): Promise<AccessTokenStatus> {
  const fromEnvironment = getSupabaseAccessToken(env) !== null
  const setting = await findSetting(db, ACCESS_TOKEN_SETTING)
  if (!setting) return { fromEnvironment, saved: null }
  const secret = await readSettingSecret(db, ACCESS_TOKEN_SETTING)
  const { secretHint, updatedAt, updatedBy } = setting
  return {
    fromEnvironment,
    saved: {
      hint: secretHint,
      updatedAt,
      updatedBy,
      readable: secret !== null,
    },
  }
}

export interface SetupView {
  screen: 'login' | 'guide'
  /** Keeps the login form with a generic 'tạm thời không kết nối được' */
  banner: boolean
  /** The exact state and its names, only in development */
  state: SetupState | null
  missing: string[]
  envWarnings: string[]
  /** Vercel reads variables at build: the steps say to redeploy */
  showVercelNote: boolean
}

/** A complete configuration whose database is failing right now */
const OUTAGE_STATES: SetupState[] = ['unreachable', 'auth', 'permission']

/**
 * What production shows instead of the guide. no_admin looks like a normal login
 * so nobody can tell whether admins exist, and schema_behind stays reachable
 * because the banner with the SQL is in the admin shell.
 */
const PRODUCTION_LOGIN_STATES: SetupState[] = [
  'ready',
  'no_admin',
  'schema_behind',
  ...OUTAGE_STATES,
]

/**
 * The whole setup, as production's guide shows it. The same words in every state, so
 * naming each variable and its rules tells a stranger nothing about this panel.
 */
export const STATIC_SETUP_STEPS: string[] = [
  'Tạo dự án Supabase ở khu vực Southeast Asia (Singapore), hoặc dùng dự án đã có: mọi bảng ở đây bắt đầu bằng cp_ nên không đụng tới bảng khác.',
  'Đặt SUPABASE_URL lấy trong Connect, và SUPABASE_SECRET_KEY là Secret key trong Settings > API Keys, không phải publishable key.',
  'Đặt APP_ENCRYPTION_KEY là 32 byte ngẫu nhiên, tạo bằng openssl rand -base64 32. Giữ một bản sao ở nơi an toàn: mất khoá này là phải nhập lại mọi bí mật đã lưu.',
  'Đặt ADMIN_EMAIL và ADMIN_PASSWORD. Mật khẩu ít nhất 12 ký tự, không dùng chữ mẫu như password, admin hay mật khẩu, không dùng dãy số.',
  'Các biến này đặt ở Project Settings > Environment Variables trên Vercel rồi bấm Redeploy, hoặc trong tệp .env khi chạy trên máy. Danh sách đầy đủ có trong .env.example.',
  'Mở SQL Editor, dán đoạn SQL bên dưới rồi bấm Run. Trên máy có SUPABASE_ACCESS_TOKEN trong .env thì chạy bun run db migrate là đủ.',
  'Tải lại trang này rồi đăng nhập lần đầu bằng ADMIN_EMAIL và ADMIN_PASSWORD.',
]

/**
 * What the login page shows. Production shows static steps with
 * no per-item state, so a stranger cannot learn which step is missing, and a
 * failing database keeps the login form with a generic banner. Development shows
 * the exact state, its names and what to do next; there too an unreachable
 * database keeps the form, so a short outage never looks like a setup problem.
 */
export function getSetupView(
  status: PanelStatus,
  { production, env = getServerEnv() }: { production: boolean; env?: ServerEnv }
): SetupView {
  const { state } = status
  const showsLogin = production
    ? PRODUCTION_LOGIN_STATES.includes(state)
    : state === 'ready' ||
      state === 'unreachable' ||
      (state === 'no_admin' && status.bootstrapConfigured)
  return {
    screen: showsLogin ? 'login' : 'guide',
    banner: production
      ? OUTAGE_STATES.includes(state)
      : state === 'unreachable',
    state: production ? null : state,
    missing: production ? [] : status.missing,
    envWarnings: production ? [] : status.envWarnings,
    showVercelNote: isVercel(env),
  }
}
