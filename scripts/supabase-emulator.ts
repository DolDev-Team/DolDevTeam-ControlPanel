import { PGlite } from '@electric-sql/pglite'
import { migrationSql } from '~/server/db/migrations'
import { openStorage } from './storage-emulator'
import type { EmulatedStorage } from './storage-emulator'

/**
 * A stand-in for a Supabase project on this machine: a real Postgres (PGlite) with
 * the real migrations, behind the part of PostgREST the panel uses, with the part of
 * Storage it uses next to it. Tests and
 * `bun run dev:local` point SUPABASE_URL at it, so the code that runs is the code
 * that ships, and the live project is never touched.
 *
 * Requests run as `service_role`, so a missing grant fails here as it would there.
 */

export interface SupabaseEmulator {
  url: string
  key: string
  /** Runs SQL as the owner of the database, past every grant */
  admin: PGlite
  storage: EmulatedStorage
  /** Empties every table and bucket, and keeps the schema */
  reset(): Promise<void>
  stop(): Promise<void>
}

export interface EmulatorOptions {
  /** A folder to keep the data in. Left out, it lives in memory */
  dataDir?: string
  port?: number
  key?: string
  /** False starts with no tables, as a new project does */
  migrate?: boolean
}

export const EMULATOR_KEY = 'sb_secret_local_emulator_only'

export const ROLES = `
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
  end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
set timezone = 'UTC';
`

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/

class BadRequest extends Error {}

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new BadRequest(`bad identifier ${name}`)
  return `"${name}"`
}

const RESERVED = ['select', 'order', 'limit', 'offset']

/**
 * `col=eq.value` and `col=is.null`, the two filters the panel sends. The value is
 * written as a quoted literal, so Postgres reads it as the column's own type, which is
 * how PostgREST compares it.
 */
function whereClause(params: URLSearchParams): string {
  const parts: string[] = []
  for (const [name, filter] of params) {
    if (RESERVED.includes(name)) continue
    if (filter === 'is.null') {
      parts.push(`t.${ident(name)} is null`)
    } else if (filter.startsWith('eq.')) {
      const literal = filter.slice(3).replaceAll("'", "''")
      parts.push(`t.${ident(name)} = '${literal}'`)
    } else {
      throw new BadRequest(`unsupported filter ${filter}`)
    }
  }
  return parts.length > 0 ? ` where ${parts.join(' and ')}` : ''
}

function orderClause(order: string | null): string {
  if (!order) return ''
  const keys = order.split(',').map((item) => {
    const [name, direction, nulls] = item.split('.')
    return `t.${ident(name)} ${direction === 'desc' ? 'desc' : 'asc'} nulls ${
      nulls === 'nullsfirst' ? 'first' : 'last'
    }`
  })
  return ` order by ${keys.join(', ')}`
}

/** The chosen columns as one JSON object, which is how PostgREST builds its answer */
function projection(select: string | null): string {
  const pairs = (select ?? '').split(',').filter(Boolean)
  if (pairs.length === 0) throw new BadRequest('select is required')
  return `json_build_object(${pairs
    .map((name) => `'${ident(name).slice(1, -1)}', t.${ident(name)}`)
    .join(', ')}) as row`
}

const STATUS_BY_CODE: Record<string, number> = {
  '23505': 409,
  '23503': 409,
  '42501': 403,
  '42P01': 404,
  '42883': 404,
}

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

type Row = { row: Record<string, unknown> }

async function handleTable(
  pg: PGlite,
  request: Request,
  table: string,
  params: URLSearchParams
): Promise<Response> {
  const name = `public.${ident(table)}`
  const columns = projection(params.get('select'))
  const where = whereClause(params)

  if (request.method === 'GET') {
    const wantsCount = request.headers.get('prefer')?.includes('count=exact')
    const total = wantsCount
      ? (
          await pg.query<{ total: number }>(
            `select count(*)::int as total from ${name} t${where}`
          )
        ).rows[0].total
      : null
    const range = request.headers.get('range')?.match(/^(\d+)-(\d+)$/)
    const offset = Number(params.get('offset') ?? range?.[1] ?? 0)
    const limit =
      params.get('limit') ??
      (range ? String(Number(range[2]) - Number(range[1]) + 1) : null)
    if (total !== null && offset > 0 && offset >= total) {
      return json({ code: 'PGRST103', message: 'Range not satisfiable' }, 416)
    }
    const { rows } = await pg.query<Row>(
      `select ${columns} from ${name} t${where}${orderClause(
        params.get('order')
      )}${limit === null ? '' : ` limit ${Number(limit)}`} offset ${offset}`
    )
    const span = rows.length > 0 ? `${offset}-${offset + rows.length - 1}` : '*'
    return json(
      rows.map(({ row }) => row),
      200,
      { 'Content-Range': `${span}/${total ?? '*'}` }
    )
  }

  if (request.method === 'POST') {
    const body = (await request.json()) as Record<string, unknown>[]
    const keys = Object.keys(body[0] ?? {}).map(ident)
    const { rows } = await pg.query<Row>(
      `with t as (
         insert into ${name} (${keys.join(', ')})
         select ${keys.join(', ')}
         from jsonb_populate_recordset(null::${name}, $1::jsonb)
         returning *
       ) select ${columns} from t`,
      [JSON.stringify(body)]
    )
    return json(
      rows.map(({ row }) => row),
      201
    )
  }

  if (request.method === 'PATCH') {
    const body = (await request.json()) as Record<string, unknown>
    const keys = Object.keys(body).map(ident)
    const { rows } = await pg.query<Row>(
      `with t as (
         update ${name} t set ${keys
        .map((key) => `${key} = p.${key}`)
        .join(', ')}
         from jsonb_populate_record(null::${name}, $1::jsonb) p${where}
         returning t.*
       ) select ${columns} from t`,
      [JSON.stringify(body)]
    )
    return json(rows.map(({ row }) => row))
  }

  if (request.method === 'DELETE') {
    const { rows } = await pg.query<Row>(
      `with t as (delete from ${name} t${where} returning t.*)
       select ${columns} from t`
    )
    return json(rows.map(({ row }) => row))
  }
  return json({ message: 'Method not allowed' }, 405)
}

async function handleFunction(
  pg: PGlite,
  request: Request,
  name: string
): Promise<Response> {
  const { payload } = (await request.json()) as { payload: unknown }
  const { rows } = await pg.query<{ result: unknown }>(
    `select public.${ident(name)}($1::jsonb) as result`,
    [JSON.stringify(payload)]
  )
  return json(rows[0].result)
}

async function handle(
  pg: PGlite,
  request: Request,
  key: string
): Promise<Response> {
  const url = new URL(request.url)
  if (request.headers.get('apikey') !== key) {
    return json({ message: 'Invalid API key' }, 401)
  }
  if (url.pathname === '/auth/v1/admin/users') return json({ users: [] })
  const path = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([^/]+)$/)
  if (!path) return json({ message: 'Not found' }, 404)
  try {
    return path[1]
      ? await handleFunction(pg, request, path[2])
      : await handleTable(pg, request, path[2], url.searchParams)
  } catch (error) {
    const { code, message } = error as { code?: string; message: string }
    const status = (code && STATUS_BY_CODE[code]) || 400
    return json({ code: code ?? null, message }, status)
  }
}

export async function startEmulator({
  dataDir,
  port = 0,
  key = EMULATOR_KEY,
  migrate = true,
}: EmulatorOptions = {}): Promise<SupabaseEmulator> {
  const pg = new PGlite(dataDir)
  const storage = openStorage(dataDir ? `${dataDir}-storage` : undefined)
  await pg.exec(ROLES)
  // No one listens for the reload notice here, and it does no harm
  if (migrate) await pg.exec(migrationSql())

  // One connection: each request takes it whole, with the role set around it
  let queue: Promise<unknown> = Promise.resolve()
  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    async fetch(request) {
      if (new URL(request.url).pathname.startsWith('/storage/v1/')) {
        return storage.handle(request, key)
      }
      const run = queue.then(async () => {
        await pg.exec('set role service_role')
        try {
          return await handle(pg, request, key)
        } finally {
          await pg.exec('reset role')
        }
      })
      queue = run.catch(() => undefined)
      return run
    },
  })

  return {
    url: `http://127.0.0.1:${server.port}`,
    key,
    admin: pg,
    storage,
    async reset() {
      storage.reset()
      const { rows } = await pg.query<{ name: string }>(
        `select tablename as name from pg_tables
         where schemaname = 'public' and tablename <> 'cp_schema_migrations'`
      )
      if (rows.length > 0) {
        await pg.exec(
          `truncate ${rows.map(({ name }) => `public."${name}"`).join(', ')}`
        )
      }
    },
    async stop() {
      await server.stop(true)
      await pg.close()
    },
  }
}
