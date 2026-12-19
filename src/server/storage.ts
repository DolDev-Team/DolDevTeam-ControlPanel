import 'server-only'
import { resolveBaseFetch } from './db/supabase'
import { getServerEnv, getSupabaseConnection } from './env'

/**
 * Supabase Storage, as far as the panel uses it: two public buckets it makes itself.
 * Raw fetch with the Secret key, like the database next to it.
 */

const REQUEST_TIMEOUT_MS = 15_000
const LIST_PAGE = 100

/** Published documents as files, for apps and websites to read */
export const CONFIG_BUCKET = 'cp-config'
/** Images people upload here */
export const MEDIA_BUCKET = 'cp-media'

export const IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
]

const MEDIA_FILE_LIMIT = 5_000_000

/** Both are public: their files exist to be read by people who never sign in */
const BUCKETS: Record<string, object> = {
  [CONFIG_BUCKET]: { allowed_mime_types: ['application/json'] },
  [MEDIA_BUCKET]: {
    allowed_mime_types: IMAGE_TYPES,
    file_size_limit: MEDIA_FILE_LIMIT,
  },
}

export type StorageErrorCode =
  | 'connection'
  | 'auth'
  | 'not_found'
  | 'rejected'
  | 'unconfigured'

/** A code only: what Storage answers can repeat a key or a path */
export class StorageError extends Error {
  readonly code: StorageErrorCode

  constructor(code: StorageErrorCode) {
    super(`Storage error: ${code}`)
    this.name = 'StorageError'
    this.code = code
  }
}

export function isStorageError(error: unknown): error is StorageError {
  return (
    error instanceof StorageError || (error as Error)?.name === 'StorageError'
  )
}

/** What to do about it, for the person who pressed the button */
export function storageHint(error: unknown): string {
  switch (isStorageError(error) ? error.code : 'connection') {
    case 'auth':
      return 'Supabase Storage từ chối khoá. Hãy kiểm tra lại SUPABASE_SECRET_KEY.'
    case 'rejected':
      return 'Supabase Storage không nhận tệp này. Hãy xem Storage trong dashboard của Supabase.'
    case 'not_found':
      return 'Không tìm thấy tệp này trên Supabase Storage.'
    default:
      return 'Không kết nối được Supabase Storage, hãy thử lại sau ít phút.'
  }
}

function connection() {
  try {
    return getSupabaseConnection(getServerEnv())
  } catch {
    throw new StorageError('unconfigured')
  }
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

/** Where anyone can read a file of a public bucket */
export function publicUrl(bucket: string, path: string): string {
  return `${connection().url}/storage/v1/object/public/${bucket}/${encodePath(
    path
  )}`
}

/**
 * Storage says 400 over HTTP for a missing object or bucket and puts the real status in
 * the body, so both are read.
 */
async function codeOf(response: Response): Promise<StorageErrorCode> {
  let status = response.status
  try {
    const body = (await response.json()) as { statusCode?: unknown }
    const inner = Number(body.statusCode)
    if (Number.isInteger(inner) && inner >= 400) status = inner
  } catch {
    // No JSON: the HTTP status is all there is
  }
  if (status === 401 || status === 403) return 'auth'
  if (status === 404) return 'not_found'
  return status >= 500 ? 'connection' : 'rejected'
}

async function request(
  path: string,
  init: { method: string; headers?: Record<string, string>; body?: BodyInit }
): Promise<Response> {
  const { url, key } = connection()
  let response: Response
  try {
    response = await resolveBaseFetch()(`${url}/storage/v1/${path}`, {
      ...init,
      // Storage wants the key in both, also when it is not a JWT
      headers: { apikey: key, Authorization: `Bearer ${key}`, ...init.headers },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw new StorageError('connection')
  }
  if (!response.ok) throw new StorageError(await codeOf(response))
  return response
}

function requestJson(
  path: string,
  method: string,
  body: unknown
): Promise<Response> {
  return request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** Makes the bucket. Somebody else making it at the same moment is fine too */
async function createBucket(bucket: string): Promise<void> {
  try {
    await requestJson('bucket', 'POST', {
      id: bucket,
      name: bucket,
      public: true,
      ...BUCKETS[bucket],
    })
  } catch (error) {
    if (!isStorageError(error) || error.code !== 'rejected') throw error
    await request(`bucket/${bucket}`, { method: 'GET' })
  }
}

export interface UploadOptions {
  contentType: string
  /** How long browsers and the CDN may keep a copy */
  maxAge: number
}

/** Writes a file, replacing one with the same path. The bucket is made on first use */
export async function uploadObject(
  bucket: string,
  path: string,
  bytes: Uint8Array | string,
  { contentType, maxAge }: UploadOptions
): Promise<void> {
  const send = () =>
    request(`object/${bucket}/${encodePath(path)}`, {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'Cache-Control': `max-age=${maxAge}`,
        'x-upsert': 'true',
      },
      body: bytes as BodyInit,
    })
  try {
    await send()
  } catch (error) {
    if (!isStorageError(error) || error.code !== 'not_found') throw error
    await createBucket(bucket)
    await send()
  }
}

/** A file as it is stored, past every CDN. null when there is none */
export async function readObject(
  bucket: string,
  path: string
): Promise<string | null> {
  try {
    const response = await request(
      `object/authenticated/${bucket}/${encodePath(path)}`,
      { method: 'GET' }
    )
    return await response.text()
  } catch (error) {
    if (isStorageError(error)) {
      if (error.code === 'not_found') return null
      throw error
    }
    throw new StorageError('connection')
  }
}

/** Removes files. Ones that are gone already are no error */
export async function deleteObjects(
  bucket: string,
  paths: string[]
): Promise<void> {
  if (paths.length === 0) return
  try {
    await requestJson(`object/${bucket}`, 'DELETE', { prefixes: paths })
  } catch (error) {
    if (!isStorageError(error) || error.code !== 'not_found') throw error
  }
}

export interface StoredObject {
  name: string
  size: number
  contentType: string
  createdAt: string
}

/** Every file in one folder, newest first */
export async function listObjects(
  bucket: string,
  folder: string
): Promise<StoredObject[]> {
  const found: StoredObject[] = []
  for (;;) {
    let page: unknown
    try {
      const response = await requestJson(`object/list/${bucket}`, 'POST', {
        prefix: folder,
        limit: LIST_PAGE,
        offset: found.length,
        sortBy: { column: 'created_at', order: 'desc' },
      })
      page = await response.json()
    } catch (error) {
      if (isStorageError(error) && error.code === 'not_found') return []
      throw isStorageError(error) ? error : new StorageError('connection')
    }
    if (!Array.isArray(page)) throw new StorageError('connection')
    for (const row of page as {
      name?: unknown
      created_at?: unknown
      metadata?: { size?: unknown; mimetype?: unknown } | null
    }[]) {
      found.push({
        name: String(row.name),
        size: Number(row.metadata?.size ?? 0),
        contentType: String(row.metadata?.mimetype ?? ''),
        createdAt: typeof row.created_at === 'string' ? row.created_at : '',
      })
    }
    // A folder has no metadata; this one has none inside it
    if (page.length < LIST_PAGE) return found.filter(({ size }) => size > 0)
  }
}
