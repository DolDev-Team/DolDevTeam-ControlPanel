import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

/**
 * The part of Supabase Storage the panel uses: buckets, and objects to write, read,
 * list and delete. Like the real one it answers most failures with HTTP 400 and puts
 * the status that counts in the body.
 */

export interface EmulatedObject {
  bytes: Uint8Array
  contentType: string
  cacheControl: string
  createdAt: string
}

export interface EmulatedStorage {
  /** By `<bucket>/<path>` */
  objects: Map<string, EmulatedObject>
  /** True answers everything with a 503, as an outage does */
  failing: boolean
  handle(request: Request, key: string): Promise<Response>
  reset(): void
}

interface Bucket {
  public: boolean
  types: string[] | null
  limit: number | null
}

type IndexEntry = Omit<EmulatedObject, 'bytes'> & { name: string }

interface Index {
  buckets: Record<string, Bucket>
  objects: IndexEntry[]
}

const OBJECT_NAME = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)+$/

function refuse(status: number, error: string): Response {
  return Response.json(
    { statusCode: String(status), error, message: error },
    { status: status >= 500 ? status : 400 }
  )
}

/** Keeps its files in `folder`, or only in memory without one */
export function openStorage(folder?: string): EmulatedStorage {
  const objects = new Map<string, EmulatedObject>()
  const buckets = new Map<string, Bucket>()
  const indexFile = folder && join(folder, 'index.json')
  const fileOf = (name: string) =>
    join(folder ?? '', createHash('sha256').update(name).digest('hex'))

  if (folder) mkdirSync(folder, { recursive: true })
  if (indexFile && existsSync(indexFile)) {
    const index = JSON.parse(readFileSync(indexFile, 'utf8')) as Index
    for (const [id, bucket] of Object.entries(index.buckets)) {
      buckets.set(id, bucket)
    }
    for (const { name, ...entry } of index.objects) {
      objects.set(name, { ...entry, bytes: readFileSync(fileOf(name)) })
    }
  }

  const save = () => {
    if (!indexFile) return
    const index: Index = {
      buckets: Object.fromEntries(buckets),
      objects: [...objects].map(([name, entry]) => ({
        name,
        contentType: entry.contentType,
        cacheControl: entry.cacheControl,
        createdAt: entry.createdAt,
      })),
    }
    writeFileSync(indexFile, JSON.stringify(index, null, 2))
  }

  const read = (name: string): Response => {
    const object = objects.get(name)
    if (!object) return refuse(404, 'not_found')
    return new Response(object.bytes as BodyInit, {
      headers: {
        'Content-Type': object.contentType,
        'Cache-Control': object.cacheControl,
        'Access-Control-Allow-Origin': '*',
      },
    })
  }

  const write = async (request: Request, bucketId: string, path: string) => {
    const bucket = buckets.get(bucketId)
    if (!bucket) return refuse(404, 'Bucket not found')
    const name = `${bucketId}/${path}`
    const contentType = request.headers.get('content-type') ?? ''
    const bytes = new Uint8Array(await request.arrayBuffer())
    if (!OBJECT_NAME.test(path)) return refuse(400, 'InvalidKey')
    if (bucket.types && !bucket.types.includes(contentType)) {
      return refuse(415, 'invalid_mime_type')
    }
    if (bucket.limit !== null && bytes.length > bucket.limit) {
      return refuse(413, 'Payload too large')
    }
    const old = objects.get(name)
    if (old && request.headers.get('x-upsert') !== 'true') {
      return refuse(409, 'Duplicate')
    }
    objects.set(name, {
      bytes,
      contentType,
      cacheControl: request.headers.get('cache-control') ?? 'no-cache',
      createdAt: old?.createdAt ?? new Date().toISOString(),
    })
    if (folder) writeFileSync(fileOf(name), bytes)
    save()
    return Response.json({ Key: name })
  }

  const list = async (request: Request, bucketId: string) => {
    const { prefix, limit, offset } = (await request.json()) as {
      prefix: string
      limit: number
      offset: number
    }
    const start = `${bucketId}/${prefix}/`
    const rows = [...objects]
      .filter(([name]) => name.startsWith(start))
      .map(([name, { bytes, contentType, createdAt }]) => ({
        name: name.slice(start.length),
        created_at: createdAt,
        metadata: { size: bytes.length, mimetype: contentType },
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
    return Response.json(rows.slice(offset, offset + limit))
  }

  const remove = async (request: Request, bucketId: string) => {
    const { prefixes } = (await request.json()) as { prefixes: string[] }
    for (const path of prefixes) {
      const name = `${bucketId}/${path}`
      if (!objects.delete(name)) continue
      if (folder) rmSync(fileOf(name), { force: true })
    }
    save()
    return Response.json([])
  }

  const storage: EmulatedStorage = {
    objects,
    failing: false,
    async handle(request, key) {
      if (storage.failing) return refuse(503, 'Unavailable')
      const { method } = request
      const path = decodeURIComponent(
        new URL(request.url).pathname.slice('/storage/v1/'.length)
      )
      const [area, first, ...rest] = path.split('/')
      if (area === 'object' && first === 'public' && method === 'GET') {
        return buckets.get(rest[0])?.public
          ? read(rest.join('/'))
          : refuse(404, 'Bucket not found')
      }
      if (
        request.headers.get('apikey') !== key ||
        request.headers.get('authorization') !== `Bearer ${key}`
      ) {
        return refuse(403, 'Unauthorized')
      }
      if (area === 'bucket' && method === 'GET') {
        return buckets.has(first)
          ? Response.json({ id: first })
          : refuse(404, 'Bucket not found')
      }
      if (area === 'bucket' && method === 'POST') {
        const body = (await request.json()) as {
          id: string
          public?: boolean
          allowed_mime_types?: string[]
          file_size_limit?: number
        }
        if (buckets.has(body.id)) return refuse(409, 'Duplicate')
        buckets.set(body.id, {
          public: body.public ?? false,
          types: body.allowed_mime_types ?? null,
          limit: body.file_size_limit ?? null,
        })
        save()
        return Response.json({ name: body.id })
      }
      if (area !== 'object') return refuse(404, 'Not found')
      if (first === 'authenticated' && method === 'GET') {
        return read(rest.join('/'))
      }
      if (first === 'list' && method === 'POST') return list(request, rest[0])
      if (method === 'DELETE') return remove(request, first)
      if (method === 'POST') return write(request, first, rest.join('/'))
      return refuse(405, 'Method not allowed')
    },
    reset() {
      objects.clear()
      buckets.clear()
      if (folder) {
        rmSync(folder, { recursive: true, force: true })
        mkdirSync(folder, { recursive: true })
      }
    },
  }
  return storage
}
