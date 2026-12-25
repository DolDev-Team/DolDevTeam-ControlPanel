import 'server-only'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { ZodError } from 'zod'
import type { z } from 'zod'
import { can } from '~/lib/permissions'
import type { Layer } from '~/lib/platforms'
import { stepUpRetrySeconds, verifyCurrentPassword } from './auth/login'
import { isPasswordBusyError } from './auth/password'
import { clientIp } from './auth/rate-limit'
import {
  getSessionCookieName,
  loadSession,
  verifySessionToken,
} from './auth/session'
import type {
  AdminSession,
  CookieSpec,
  LoadedSession,
  SessionPayload,
} from './auth/session'
import { isAppBackendError } from './app-backend/client'
import { getDb, isDbError } from './db'
import type { Database, DbError } from './db'
import { getSessionSecret, isDevelopment, isProduction } from './env'
import { writeAudit } from './repositories/audit'
import type { AuditEntry } from './repositories/audit'
import { findProject, listEnvironments } from './repositories/projects'
import type { Environment, Project } from './repositories/projects'
import { hasUnstorableText, isRepositoryError } from './repositories/shared'
import { isStorageError, storageHint } from './storage'
import { isManagementError } from './supabase-management'

/** `member` is anyone signed in. What they may touch is the route's own question */
export type RouteAccess = 'public' | 'member' | 'owner'

const GENERIC_UNAVAILABLE = 'Tạm thời không kết nối được, hãy thử lại sau'
const KILOBYTE = 1024
const DEFAULT_MAX_BODY = 256 * KILOBYTE

/**
 * Any id, slug or key a row can have, within a length. It only ever reaches the
 * database as a parameter, so the shape does not have to be narrower than this.
 */
const ROUTE_ID = /^[^\u0000-\u001f\u007f]{1,128}$/

interface ApiErrorOptions {
  fieldErrors?: Record<string, string[]>
  details?: Record<string, unknown>
  headers?: Record<string, string>
}

/** A refusal with a status and a fixed message written in this code */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors?: Record<string, string[]>
  readonly details?: Record<string, unknown>
  readonly headers?: Record<string, string>

  constructor(
    status: number,
    code: string,
    message: string,
    options: ApiErrorOptions = {}
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fieldErrors = options.fieldErrors
    this.details = options.details
    this.headers = options.headers
  }
}

/** The refusal for a record that does not exist */
export function notFoundError(): ApiError {
  return new ApiError(404, 'not_found', 'Không tìm thấy nội dung này')
}

/** The refusal for something this person may see but not do */
export function forbiddenError(): ApiError {
  return new ApiError(
    403,
    'forbidden',
    'Bạn không có quyền thực hiện thao tác này'
  )
}

/** A route parameter, refused as a plain 404 if it could not be an id */
export function routeId(params: Record<string, string>, name = 'id'): string {
  const value = params[name]
  if (typeof value !== 'string' || !ROUTE_ID.test(value)) throw notFoundError()
  return value
}

/** What a handler returns to set a status or cookies along with its data */
export class RouteResult {
  constructor(
    readonly data: unknown,
    readonly init: { status?: number; cookies?: CookieSpec[] } = {}
  ) {}
}

/** Data with a status or cookies; plain return values are 200 with no cookies */
export function respond(
  data: unknown,
  init: { status?: number; cookies?: CookieSpec[] }
): RouteResult {
  return new RouteResult(data, init)
}

/** Everything a handler can use. `admin` is null only on public routes */
export interface RouteContext<Access extends RouteAccess, Body> {
  request: NextRequest
  params: Record<string, string>
  body: Body
  db: Database
  admin: Access extends 'public' ? null : AdminSession
  /** The verified cookie of this request; null only on public routes */
  session: Access extends 'public' ? null : LoadedSession['payload']
  /** The raw body, for a file. Stops at `maxBody`, and reads nothing until called */
  readBytes(): Promise<Uint8Array>
  /** Writes to the log as this person. It never throws */
  audit(entry: Omit<AuditEntry, 'actor' | 'ip'>): Promise<void>
}

export interface RouteOptions<
  Access extends RouteAccess,
  Schema extends z.ZodTypeAny | undefined
> {
  /** Required, so a route can never become open to anyone by omission */
  access: Access
  /** Parses a JSON body; failures answer 422 with fieldErrors */
  schema?: Schema
  /** Bytes */
  maxBody?: number
  /** Requires a correct `currentPassword` in the body */
  stepUp?: boolean
  /** Runs after the origin check, before the body is touched: login's limiter */
  beforeBody?: (request: NextRequest) => void
  /** Lets a session that must change its password reach this route */
  allowMustChange?: boolean
}

type BodyOf<Schema> = Schema extends z.ZodTypeAny ? z.output<Schema> : undefined

type NextRouteContext = { params: Promise<Record<string, string>> }

export type AdminRouteHandler = ((
  request: NextRequest,
  context?: NextRouteContext
) => Promise<NextResponse>) & { adminRoute: AdminRouteInfo }

/** What a test can ask a route, without calling it */
export interface AdminRouteInfo {
  access: RouteAccess
  stepUp: boolean
  allowMustChange: boolean
  maxBody: number
  /** What projectRoute asks for; a function when it depends on the address */
  permission?: ProjectPermission
}

/** The host of a request, the way this origin's scheme would write it */
function hostOf(protocol: string, header: string | null): string | null {
  if (!header) return null
  try {
    return new URL(`${protocol}//${header.split(',')[0]}`).host
  } catch {
    return null
  }
}

/**
 * CSRF protection: a browser always sends Origin on these methods, and a site
 * cannot fake it or add x-forwarded-host without failing the preflight. A value
 * that is missing, `null`, unparsable or not exactly an http(s) origin is refused.
 */
export function isOriginAllowed(headers: Headers): boolean {
  const origin = headers.get('origin')
  if (!origin) return false
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  if (url.origin !== origin.toLowerCase()) return false
  return (
    hostOf(url.protocol, headers.get('x-forwarded-host')) === url.host ||
    hostOf(url.protocol, headers.get('host')) === url.host
  )
}

/** A body over the limit, whether announced or found while reading */
function tooLarge(): ApiError {
  return new ApiError(413, 'payload_too_large', 'Dữ liệu gửi lên quá lớn')
}

/** Refuses what the request itself announces as too large, reading nothing */
function assertDeclaredLength(request: NextRequest, limit: number): void {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) throw tooLarge()
}

/**
 * Reads the body, stopping at the limit. Content-Length can be absent or wrong,
 * and Next sets no limit of its own under `next start`.
 */
async function readLimited(
  request: NextRequest,
  limit: number
): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      await reader.cancel().catch(() => undefined)
      throw tooLarge()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

/**
 * Parses a JSON body. Bad JSON is the sender's fault and says nothing else, and
 * that includes nesting so deep that walking it runs out of stack.
 */
function parseJson(bytes: Uint8Array): unknown {
  let value: unknown
  let unstorable: boolean
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    unstorable = hasUnstorableText(value)
  } catch {
    throw new ApiError(400, 'invalid_json', 'Dữ liệu gửi lên không hợp lệ')
  }
  if (unstorable) {
    throw new ApiError(422, 'invalid_text', 'Nội dung có ký tự không hợp lệ')
  }
  return value
}

/**
 * Refuses a request with no genuine session before the database is even opened: a
 * stranger gets the same answer whatever state the database is in, and learns
 * nothing from the hints that help a signed-in admin.
 */
function assertSignedSession(request: NextRequest): void {
  const token = request.cookies.get(getSessionCookieName())?.value
  if (!token || !verifySessionToken(token)) {
    throw new ApiError(401, 'unauthorized', 'Phiên đăng nhập đã hết hạn')
  }
}

/**
 * Refuses when no session could ever be valid. In production a stranger must not learn
 * which part of the setup is missing: the login route answers like a database
 * that cannot be reached, and any other route like a missing session.
 */
function assertAdminEnabled(access: RouteAccess): void {
  if (getSessionSecret()) return
  if (!isProduction()) {
    throw new ApiError(
      503,
      'admin_disabled',
      'Khu quản trị chưa được cấu hình. Xem hướng dẫn ở trang đăng nhập.'
    )
  }
  if (access === 'public') {
    throw new ApiError(503, 'service_unavailable', GENERIC_UNAVAILABLE)
  }
}

/** Who may do what, from a session this function has checked itself */
async function authenticate(
  request: NextRequest,
  db: Database,
  access: 'member' | 'owner',
  allowMustChange: boolean
): Promise<LoadedSession> {
  const token = request.cookies.get(getSessionCookieName())?.value
  const session = await loadSession(db, token)
  if (!session) {
    throw new ApiError(401, 'unauthorized', 'Phiên đăng nhập đã hết hạn')
  }
  if (access === 'owner' && !session.admin.isOwner) throw forbiddenError()
  if (session.admin.mustChangePassword && !allowMustChange) {
    throw new ApiError(
      403,
      'must_change_password',
      'Bạn cần đổi mật khẩu trước khi tiếp tục'
    )
  }
  return session
}

const WRONG_PASSWORD = 'Mật khẩu hiện tại không đúng'

/**
 * Checks a password someone already signed in typed. Never 401: the client answers
 * that with a re-login dialog, and this session is still perfectly valid.
 */
export async function requireCurrentPassword(
  db: Database,
  admin: AdminSession,
  session: Pick<SessionPayload, 'iat'>,
  password: unknown
): Promise<void> {
  const result = await verifyCurrentPassword(
    db,
    admin,
    session,
    typeof password === 'string' ? password : ''
  )
  if (result === 'limited') {
    throw new ApiError(
      429,
      'step_up_limited',
      'Bạn đã nhập sai mật khẩu quá nhiều lần. Hãy thử lại sau ít phút, hoặc đăng nhập lại',
      { headers: { 'Retry-After': String(stepUpRetrySeconds()) } }
    )
  }
  if (result === 'locked') {
    throw new ApiError(
      423,
      'account_locked',
      'Tài khoản đang tạm khoá, thử lại sau'
    )
  }
  if (result === 'wrong') {
    throw new ApiError(422, 'wrong_password', WRONG_PASSWORD, {
      fieldErrors: { currentPassword: [WRONG_PASSWORD] },
    })
  }
}

/** The dotted form of a path, as React Hook Form names its fields */
function fieldErrorsOf(error: ZodError): Record<string, string[]> {
  const errors = new Map<string, string[]>()
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'root'
    errors.set(key, [...(errors.get(key) ?? []), issue.message])
  }
  return Object.fromEntries(errors)
}

/**
 * The next step for a logged-in admin. An anonymous visitor gets none of it:
 * assertSignedSession stops one first, and public routes answer generically.
 */
function databaseHint(error: DbError): string {
  if (error.advice === 'expose_public_schema') {
    return 'Hãy bật schema public trong Data API settings của Supabase.'
  }
  if (error.advice === 'database_not_configured') {
    return 'Cơ sở dữ liệu chưa được cấu hình. Xem hướng dẫn ở trang đăng nhập.'
  }
  switch (error.code) {
    case 'permission':
      return 'Cơ sở dữ liệu từ chối quyền truy cập. Hãy chạy lại đoạn SQL trong SQL Editor.'
    case 'missing_schema':
      return 'Chưa có các bảng dữ liệu. Hãy chạy đoạn SQL cài đặt trong SQL Editor.'
    case 'schema_behind':
      return 'Cấu trúc dữ liệu đã cũ. Hãy chạy đoạn SQL cập nhật trong SQL Editor.'
    case 'auth':
      return 'Khoá truy cập cơ sở dữ liệu bị từ chối. Hãy kiểm tra lại cấu hình.'
    default:
      return GENERIC_UNAVAILABLE
  }
}

/** Writes one failure to the log: a route and a code or error name, never a value */
function logFailure(request: NextRequest, code: string, error: unknown): void {
  // eslint-disable-next-line no-console
  console.error(
    `Admin API failed: ${request.method} ${request.nextUrl.pathname} (${code})`
  )
  // eslint-disable-next-line no-console
  if (isDevelopment()) console.error(error)
}

/** The JSON every failure answers with */
function failure(
  status: number,
  error: {
    code: string
    message: string
    fieldErrors?: Record<string, string[]>
    details?: Record<string, unknown>
  },
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(
    { ok: false, error },
    { status, headers: { 'Cache-Control': 'no-store', ...headers } }
  )
}

/** Turns anything thrown into a response. What is not recognised stays private */
function errorResponse(
  error: unknown,
  request: NextRequest,
  access: RouteAccess
): NextResponse {
  if (error instanceof ApiError) {
    const { status, code, message, fieldErrors, details, headers } = error
    return failure(status, { code, message, fieldErrors, details }, headers)
  }
  if (isRepositoryError(error)) {
    const { status, code, message, fieldErrors, details } = error
    return failure(status, { code, message, fieldErrors, details })
  }
  if (error instanceof ZodError) {
    return failure(422, {
      code: 'validation',
      message: 'Dữ liệu chưa hợp lệ',
      fieldErrors: fieldErrorsOf(error),
    })
  }
  if (isPasswordBusyError(error)) {
    return failure(
      429,
      {
        code: 'too_busy',
        message: 'Hệ thống đang bận, hãy thử lại sau giây lát',
      },
      { 'Retry-After': '1' }
    )
  }
  if (isDbError(error)) {
    logFailure(request, error.code, error)
    if (error.code === 'unique_violation') {
      return failure(409, {
        code: 'unique_violation',
        message: 'Giá trị này đã tồn tại',
      })
    }
    if (error.code === 'unknown') {
      return failure(500, {
        code: 'internal_error',
        message: 'Đã có lỗi xảy ra, hãy thử lại',
      })
    }
    return access === 'public'
      ? failure(503, {
          code: 'service_unavailable',
          message: GENERIC_UNAVAILABLE,
        })
      : failure(503, { code: error.code, message: databaseHint(error) })
  }
  if (isStorageError(error)) {
    logFailure(request, `storage ${error.code}`, error)
    return failure(503, {
      code: 'storage_unavailable',
      message: storageHint(error),
    })
  }
  if (isManagementError(error)) {
    logFailure(request, `management ${error.code}`, error)
    return failure(error.status, { code: error.code, message: error.message })
  }
  if (isAppBackendError(error)) {
    logFailure(request, `app backend ${error.code}`, error)
    return failure(error.status, { code: error.code, message: error.message })
  }
  logFailure(request, (error as Error)?.name ?? 'unhandled', error)
  return failure(500, {
    code: 'internal_error',
    message: 'Đã có lỗi xảy ra, hãy thử lại',
  })
}

/** The JSON every success answers with */
function success(result: unknown): NextResponse {
  const { data, init } =
    result instanceof RouteResult
      ? result
      : { data: result, init: {} as RouteResult['init'] }
  const response = NextResponse.json(
    { ok: true, data: data ?? null },
    {
      status: init.status ?? 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  )
  for (const cookie of init.cookies ?? []) response.cookies.set(cookie)
  return response
}

type AnyOptions = RouteOptions<RouteAccess, z.ZodTypeAny | undefined>

interface AuthorizeInput {
  db: Database
  admin: AdminSession | null
  params: Record<string, string>
}

/**
 * The checks every route shares, in this order: origin on every non-GET (public too),
 * the route's own brake, admin enabled, a genuine session cookie, the database, the
 * session, what this person may do, body size, parsing, the step-up password, and only
 * then the handler. Anything thrown becomes `{ ok: false, error }`.
 */
function buildRoute(
  options: AnyOptions,
  authorize: (input: AuthorizeInput) => Promise<object>,
  handler: (context: never) => Promise<unknown>,
  permission?: ProjectPermission
): AdminRouteHandler {
  const limit = options.maxBody ?? DEFAULT_MAX_BODY
  const route = async (
    request: NextRequest,
    next?: NextRouteContext
  ): Promise<NextResponse> => {
    try {
      const isSafeMethod = request.method === 'GET' || request.method === 'HEAD'
      if (!isSafeMethod && !isOriginAllowed(request.headers)) {
        throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ')
      }
      options.beforeBody?.(request)
      assertAdminEnabled(options.access)
      if (options.access !== 'public') assertSignedSession(request)
      const db = await getDb()
      const session =
        options.access === 'public'
          ? null
          : await authenticate(
              request,
              db,
              options.access,
              options.allowMustChange ?? false
            )
      const admin = session?.admin ?? null
      const params = (await next?.params) ?? {}
      const scope = await authorize({ db, admin, params })

      if (!isSafeMethod) assertDeclaredLength(request, limit)
      const body: unknown = options.schema
        ? options.schema.parse(parseJson(await readLimited(request, limit)))
        : undefined
      if (options.stepUp) {
        // A public route with stepUp has no session, and fails here rather than pass
        const loaded = session as LoadedSession
        await requireCurrentPassword(
          db,
          loaded.admin,
          loaded.payload,
          (body as { currentPassword?: unknown } | undefined)?.currentPassword
        )
      }
      const ip = clientIp(request.headers)
      const projectId = (scope as { project?: Project }).project?.id
      const audit = (entry: Omit<AuditEntry, 'actor' | 'ip'>) =>
        writeAudit(db, { projectId, ...entry, actor: admin, ip })
      return success(
        await handler({
          request,
          params,
          body,
          db,
          admin,
          session: session?.payload ?? null,
          readBytes: () => readLimited(request, limit),
          audit,
          ...scope,
        } as never)
      )
    } catch (error) {
      return errorResponse(error, request, options.access)
    }
  }
  return Object.assign(route, {
    adminRoute: {
      access: options.access,
      stepUp: options.stepUp ?? false,
      allowMustChange: options.allowMustChange ?? false,
      maxBody: limit,
      permission,
    },
  })
}

/**
 * The one way an admin API route outside a project is built, so no route can forget a
 * check.
 *
 *   export const dynamic = 'force-dynamic'
 *   export const POST = adminRoute({ access: 'owner', schema }, async (ctx) => data)
 */
export function adminRoute<
  Access extends RouteAccess,
  Schema extends z.ZodTypeAny | undefined = undefined
>(
  options: RouteOptions<Access, Schema>,
  handler: (context: RouteContext<Access, BodyOf<Schema>>) => Promise<unknown>
): AdminRouteHandler {
  return buildRoute(options as AnyOptions, async () => ({}), handler)
}

/** One permission, or the one this address needs. undefined there is a 404 */
export type ProjectPermission =
  | string
  | ((params: Record<string, string>) => string | undefined)

export interface ProjectContext<Body> extends RouteContext<'member', Body> {
  project: Project
  /** Refuses unless the route's permission covers every one of these layers */
  requireLayers(layers: Layer[]): void
}

/**
 * A route under /api/admin/projects/[project]. A project this person cannot see does
 * not exist as far as the answer goes; one they can see, with something they may not
 * do, is a 403. Both are settled before the body is read.
 */
export function projectRoute<
  Schema extends z.ZodTypeAny | undefined = undefined
>(
  {
    permission,
    ...options
  }: Omit<RouteOptions<'member', Schema>, 'access'> & {
    permission: ProjectPermission
  },
  handler: (context: ProjectContext<BodyOf<Schema>>) => Promise<unknown>
): AdminRouteHandler {
  const authorize = async ({ db, admin, params }: AuthorizeInput) => {
    const project = await findProject(db, routeId(params, 'project'))
    const access = admin?.access
    const projectId = project?.id ?? null
    if (!project || !access || !can(access, 'project.read', { projectId })) {
      throw notFoundError()
    }
    const wanted =
      typeof permission === 'function' ? permission(params) : permission
    if (!wanted) throw notFoundError()
    if (!can(access, wanted, { projectId })) throw forbiddenError()
    const requireLayers = (layers: Layer[]) => {
      if (layers.some((layer) => !can(access, wanted, { projectId, layer }))) {
        throw new ApiError(
          403,
          'forbidden_platform',
          'Vai trò của bạn không cho phép đổi một số nền tảng trong thay đổi này'
        )
      }
    }
    return { project, requireLayers }
  }
  return buildRoute(
    { ...options, access: 'member' } as AnyOptions,
    authorize,
    handler,
    permission
  )
}

export interface EnvironmentContext<Body> extends ProjectContext<Body> {
  environment: Environment
}

/** A route under /api/admin/projects/[project]/env/[env] */
export function environmentRoute<
  Schema extends z.ZodTypeAny | undefined = undefined
>(
  options: Parameters<typeof projectRoute<Schema>>[0],
  handler: (context: EnvironmentContext<BodyOf<Schema>>) => Promise<unknown>
): AdminRouteHandler {
  return projectRoute(options, async (context) => {
    const key = routeId(context.params, 'env')
    const environments = await listEnvironments(context.db, context.project.id)
    const environment = environments.find((row) => row.key === key)
    if (!environment) throw notFoundError()
    return handler({ ...context, environment })
  })
}
