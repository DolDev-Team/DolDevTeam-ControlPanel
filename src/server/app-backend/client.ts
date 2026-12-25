import 'server-only'
import {
  getServerEnv,
  isWrongSupabaseKey,
  looksLikeJwt,
  parseSupabaseUrl,
} from '../env'

/**
 * Requests to the Supabase project of an app, not the panel's own: its Data API and its
 * Auth admin API, with the Secret key kept on the project's connection. What fails
 * becomes a fixed sentence. Nothing an app's server answers is ever shown or logged,
 * since a refusal can repeat a whole row.
 */

const TIMEOUT_MS = 10_000

export type AppBackendCode =
  | 'not_configured'
  | 'secret_unreadable'
  | 'bad_connection'
  | 'panel_database'
  | 'connection'
  | 'auth'
  | 'permission'
  | 'missing_backend'
  | 'missing_column'
  | 'not_found'
  | 'past_end'
  | 'duplicate'
  | 'email_taken'
  | 'missing_reference'
  | 'weak_password'
  | 'out_of_range'
  | 'rejected'
  | 'busy'
  | 'unavailable'
  | 'invalid_response'

const ERRORS: Record<AppBackendCode, [status: number, message: string]> = {
  not_configured: [
    409,
    'Môi trường này chưa có kết nối Supabase kèm Secret key',
  ],
  secret_unreadable: [
    409,
    'Không giải mã được Secret key đã lưu: APP_ENCRYPTION_KEY đã đổi. Hãy nhập lại khoá ở Kết nối',
  ],
  bad_connection: [
    409,
    'Kết nối Supabase đang giữ địa chỉ không đúng hoặc khoá công khai. Hãy sửa ở Kết nối',
  ],
  panel_database: [
    409,
    'Địa chỉ này là Supabase của chính trang quản trị, không phải của một app',
  ],
  connection: [
    503,
    'Không kết nối được Supabase của app. Project có thể đang tạm dừng, hoặc địa chỉ chưa đúng',
  ],
  auth: [
    502,
    'Supabase của app từ chối khoá. Hãy lấy lại Secret key và nhập ở Kết nối',
  ],
  permission: [
    403,
    'Cơ sở dữ liệu của app chưa cấp quyền này cho service_role',
  ],
  missing_backend: [
    404,
    'Cơ sở dữ liệu của app không có bảng hoặc hàm này. Hãy xem lại khai báo, và kiểm tra schema public đã mở trong Data API',
  ],
  missing_column: [
    409,
    'Cơ sở dữ liệu của app không có một trong các cột đã khai báo. Hãy xem lại khai báo',
  ],
  not_found: [404, 'Không tìm thấy nội dung này'],
  past_end: [404, 'Trang này không có dòng nào'],
  duplicate: [409, 'Đã có dữ liệu như vậy trong app'],
  email_taken: [409, 'Email này đã có tài khoản trong app'],
  missing_reference: [
    409,
    'Dữ liệu liên quan chưa có, hoặc đang được dùng ở bảng khác',
  ],
  weak_password: [422, 'Mật khẩu chưa đủ mạnh theo cài đặt của app'],
  out_of_range: [422, 'Số này vượt quá mức cột cho phép'],
  rejected: [422, 'Cơ sở dữ liệu của app không nhận giá trị này'],
  busy: [429, 'Supabase của app đang nhận quá nhiều yêu cầu, hãy thử lại sau'],
  unavailable: [503, 'Supabase của app đang gặp sự cố, hãy thử lại sau'],
  invalid_response: [502, 'Supabase của app trả lời không đúng dạng mong đợi'],
}

/** A refusal with a message written here. `detail` is at most an error code */
export class AppBackendError extends Error {
  readonly code: AppBackendCode
  readonly status: number

  constructor(code: AppBackendCode, detail?: string) {
    const [status, message] = ERRORS[code]
    super(detail ? `${message} (mã ${detail})` : message)
    this.name = 'AppBackendError'
    this.code = code
    this.status = status
  }
}

/** True also when bundling produced two copies of the class */
export function isAppBackendError(error: unknown): error is AppBackendError {
  return (
    error instanceof AppBackendError ||
    (error as Error)?.name === 'AppBackendError'
  )
}

export interface AppBackend {
  /** Origin only */
  url: string
  key: string
}

/** The origin of an address, or null for one that cannot be used */
function originOf(url: string): string | null {
  try {
    return parseSupabaseUrl(url)
  } catch {
    return null
  }
}

/**
 * A connection ready to use, or an error that says which part is wrong. The panel's own
 * database is never one: whoever edits its tables could make themselves its owner.
 */
export function appBackend(url: string, key: string): AppBackend {
  const origin = originOf(url)
  if (!origin || isWrongSupabaseKey(key)) {
    throw new AppBackendError('bad_connection')
  }
  if (origin === originOf(getServerEnv().SUPABASE_URL ?? '')) {
    throw new AppBackendError('panel_database')
  }
  return { url: origin, key }
}

const BY_CODE: Record<string, AppBackendCode> = {
  '42501': 'permission',
  '42P01': 'missing_backend',
  '42883': 'missing_backend',
  PGRST106: 'missing_backend',
  PGRST202: 'missing_backend',
  PGRST205: 'missing_backend',
  '42703': 'missing_column',
  PGRST204: 'missing_column',
  PGRST103: 'past_end',
  '23505': 'duplicate',
  email_exists: 'email_taken',
  phone_exists: 'duplicate',
  user_already_exists: 'email_taken',
  '23503': 'missing_reference',
  '22003': 'out_of_range',
  weak_password: 'weak_password',
  user_not_found: 'not_found',
  over_request_rate_limit: 'busy',
}

/** Only codes look like this, so nothing else of an answer can reach a person */
const SAFE_CODE = /^[A-Za-z0-9_]{1,40}$/

/** What went wrong, from the status and the code the answer carries */
function toError(status: number, body: unknown): AppBackendError {
  const { code, error_code: named } = (body ?? {}) as Record<string, unknown>
  const raw = typeof named === 'string' ? named : code
  const found = typeof raw === 'string' && SAFE_CODE.test(raw) ? raw : undefined
  if (found && Object.hasOwn(BY_CODE, found)) {
    const known = BY_CODE[found]
    // The sentence already says all that this code does
    return new AppBackendError(
      known,
      known === 'email_taken' ? undefined : found
    )
  }
  if (status === 401 || status === 403) return new AppBackendError('auth')
  if (status === 404) return new AppBackendError('not_found', found)
  if (status === 429) return new AppBackendError('busy')
  if (status >= 500) return new AppBackendError('unavailable', found)
  return new AppBackendError('rejected', found)
}

export interface AppRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, string>
  headers?: Record<string, string>
  body?: unknown
}

export interface AppAnswer {
  data: unknown
  headers: Headers
}

/** One request. Never redirected, so the key cannot follow one to somewhere else */
export async function appFetch(
  { url, key }: AppBackend,
  path: string,
  { method = 'GET', query, headers, body }: AppRequest = {}
): Promise<AppAnswer> {
  const search = query ? `?${new URLSearchParams(query)}` : ''
  let response: Response
  let text: string
  try {
    response = await fetch(`${url}${path}${search}`, {
      method,
      headers: {
        apikey: key,
        // New keys are not tokens, and the gateway refuses them here
        ...(looksLikeJwt(key) ? { Authorization: `Bearer ${key}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    text = await response.text()
  } catch {
    throw new AppBackendError('connection')
  }
  let data: unknown = null
  if (text !== '') {
    try {
      data = JSON.parse(text)
    } catch {
      if (response.ok) throw new AppBackendError('invalid_response')
    }
  }
  if (!response.ok) throw toError(response.status, data)
  return { data, headers: response.headers }
}

/** Calls a function of the app's database by the names of its arguments */
export async function appFunction(
  backend: AppBackend,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const { data } = await appFetch(backend, `/rest/v1/rpc/${name}`, {
    method: 'POST',
    body: args,
  })
  return data
}

/** Fails unless the key is a Secret key of the project at this address */
export async function checkAppKey(backend: AppBackend): Promise<void> {
  await appFetch(backend, '/auth/v1/admin/users', {
    query: { page: '1', per_page: '1' },
  })
}
