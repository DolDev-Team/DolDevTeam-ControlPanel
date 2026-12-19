/** Fields of a failed API answer that the kit reads */
interface ApiFailure {
  code?: unknown
  message?: unknown
  fieldErrors?: unknown
  details?: unknown
}

const API_BASE = '/api/admin'

/** Why a call failed. `message` is always Vietnamese text that can be shown as is */
export class AdminApiError extends Error {
  status: number
  code: string
  fieldErrors?: Record<string, string[]>
  details?: Record<string, unknown>

  constructor(
    status: number,
    code: string,
    message: string,
    extra: {
      fieldErrors?: Record<string, string[]>
      details?: Record<string, unknown>
    } = {}
  ) {
    super(message)
    this.name = 'AdminApiError'
    this.status = status
    this.code = code
    this.fieldErrors = extra.fieldErrors
    this.details = extra.details
  }
}

export interface AdminFetchInit {
  method?: string
  /** Sent as JSON */
  body?: unknown
  /** Sent as is, for uploads. Takes the place of `body` */
  raw?: BodyInit
  headers?: HeadersInit
  /** false skips the re-login dialog and just throws. Default true */
  retryOn401?: boolean
  signal?: AbortSignal
}

/** Narrows to a plain JSON object */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Keeps only the well-formed entries of a fieldErrors object */
function readFieldErrors(value: unknown): Record<string, string[]> | undefined {
  if (!isObject(value)) return undefined
  const result: Record<string, string[]> = {}
  for (const [path, messages] of Object.entries(value)) {
    const list = Array.isArray(messages) ? messages : [messages]
    const texts = list.filter(
      (item): item is string => typeof item === 'string' && item !== ''
    )
    if (texts.length > 0) result[path] = texts
  }
  return Object.keys(result).length > 0 ? result : undefined
}

/** The Vietnamese message for an answer that did not come from the API itself */
export function fallbackMessage(status: number): string {
  if (status === 401) return 'Phiên đăng nhập đã hết hạn'
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này'
  if (status === 404) return 'Không tìm thấy nội dung này'
  if (status === 413) return 'Dữ liệu gửi lên quá lớn'
  if (status === 429) return 'Bạn thao tác quá nhanh, hãy thử lại sau ít phút'
  if (status >= 500) {
    return 'Máy chủ đang gặp sự cố. Thay đổi của bạn chưa được lưu, hãy thử lại sau ít phút'
  }
  return 'Không xử lý được yêu cầu, hãy thử lại'
}

/** The fallback code for a status when the body carries none */
function fallbackCode(status: number): string {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 413) return 'payload_too_large'
  if (status === 429) return 'too_many_requests'
  return status >= 500 ? 'server_error' : 'bad_response'
}

/** Text as JSON, or undefined when it is something else such as an HTML error page */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Builds the error from whatever part of the failure body is usable */
function throwFailure(status: number, failure: ApiFailure): never {
  const message =
    typeof failure.message === 'string' && failure.message !== ''
      ? failure.message
      : fallbackMessage(status)
  throw new AdminApiError(
    status,
    typeof failure.code === 'string' && failure.code !== ''
      ? failure.code
      : fallbackCode(status),
    message,
    {
      fieldErrors: readFieldErrors(failure.fieldErrors),
      details: isObject(failure.details) ? failure.details : undefined,
    }
  )
}

/**
 * Turns a status and raw body text into the data or an AdminApiError. Shared by
 * fetch and by the XHR of uploadMedia. Proxies and gateways answer HTML or plain
 * text, so nothing here assumes the body is JSON.
 */
export function parseAdminBody<T>(status: number, text: string): T {
  const body = parseJson(text)
  const isSuccess = status >= 200 && status < 300
  if (isObject(body) && body.ok === true) {
    if (isSuccess) return body.data as T
  } else if (isSuccess && text.trim() === '') {
    return undefined as T
  } else if (isSuccess) {
    // A 200 that is not the API's envelope, such as a login page behind a proxy
    throw new AdminApiError(
      status,
      'bad_response',
      'Máy chủ trả về dữ liệu không đọc được, hãy tải lại trang và thử lại'
    )
  }

  const failure: ApiFailure =
    isObject(body) && isObject(body.error) ? body.error : {}
  return throwFailure(status, failure)
}

/** Text for any thrown value, for a toast or a save bar */
export function errorMessage(error: unknown): string {
  if (error instanceof AdminApiError) return error.message
  return fallbackMessage(500)
}

/** The error for a request that never got an answer */
export function networkError(): AdminApiError {
  return new AdminApiError(
    0,
    'network',
    'Không kết nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  )
}

type ReloginHandler = () => Promise<boolean>

let reloginHandler: ReloginHandler | null = null

/** ReloginProvider installs the dialog here. Returns the uninstall function */
export function setReloginHandler(handler: ReloginHandler): () => void {
  reloginHandler = handler
  return () => {
    if (reloginHandler === handler) reloginHandler = null
  }
}

/** Opens the re-login dialog. False when it was dismissed or is not mounted */
export function requestRelogin(): Promise<boolean> {
  return reloginHandler ? reloginHandler() : Promise.resolve(false)
}

/** Whether this failure is an expired session that re-login can cure */
export function isSessionExpired(error: unknown): boolean {
  return (
    error instanceof AdminApiError &&
    error.status === 401 &&
    error.code === 'unauthorized'
  )
}

/** One request, without the re-login handling */
async function request<T>(path: string, init: AdminFetchInit): Promise<T> {
  const headers = new Headers(init.headers)
  let body: BodyInit | undefined = init.raw
  if (init.raw === undefined && init.body !== undefined) {
    body = JSON.stringify(init.body)
    headers.set('Content-Type', 'application/json')
  }
  const method = init.method ?? (body === undefined ? 'GET' : 'POST')
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body,
      cache: 'no-store',
      credentials: 'same-origin',
      signal: init.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    throw networkError()
  }
  return parseAdminBody<T>(response.status, await response.text())
}

/**
 * Calls the admin API. Paths are relative to /api/admin, so `adminFetch('/apps')`.
 * Unwraps `{ ok, data }` and throws AdminApiError otherwise. When the session has
 * expired it waits for the re-login dialog, with the page and its form untouched,
 * then retries once.
 */
export async function adminFetch<T>(
  path: string,
  init: AdminFetchInit = {}
): Promise<T> {
  try {
    return await request<T>(path, init)
  } catch (error) {
    if (init.retryOn401 === false || !isSessionExpired(error)) throw error
    if (!(await requestRelogin())) throw error
    return request<T>(path, init)
  }
}
