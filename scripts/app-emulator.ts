import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import {
  APP_FUNCTIONS_SQL,
  APP_SCHEMA_SQL,
  AUTH_SCHEMA_SQL,
  sampleDataSql,
} from './app-fixture'
import { ROLES } from './supabase-emulator'

/**
 * A stand-in for the Supabase project of an app: PostgREST as the modules about apps
 * use it, and the Auth admin API, over a real Postgres. It is separate from the panel's
 * own stand-in because it is another project, with another key, and because the two talk
 * to Supabase in different ways.
 *
 * What it answers, errors included, follows PostgREST 14 and supabase/auth. Anything
 * the panel does not send is refused rather than guessed at.
 */

export const APP_EMULATOR_KEY = 'sb_secret_local_app_emulator_only'

export interface AppEmulator {
  url: string
  key: string
  /** Runs SQL as the owner of the database, past every grant */
  admin: PGlite
  /** Every request that came in, newest last: a method, a path and its query */
  requests: { method: string; url: string; authorization: string | null }[]
  /** Back to the sample data */
  reset(): Promise<void>
  stop(): Promise<void>
}

export interface AppEmulatorOptions {
  dataDir?: string
  port?: number
  /** False leaves out the functions an app may not have */
  functions?: boolean
}

/** An answer PostgREST or Auth would give, thrown from wherever it is found out */
class Refusal extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {
    super(String(body.message ?? body.msg))
  }
}

const badRequest = (message: string) =>
  new Refusal(400, { code: 'PGRST100', message })

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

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

// ---------- The Data API ----------

/** Reads `(a.eq."x",or(b.is.null,c.ilike."*y*"))`, quotes and all */
class LogicParser {
  private at = 0

  constructor(private readonly text: string) {}

  static read(operator: 'and' | 'or', text: string): string {
    const parser = new LogicParser(text)
    const sql = parser.list(operator)
    if (parser.at !== text.length) throw badRequest('unexpected end of logic')
    return sql
  }

  private take(expected: string): void {
    if (!this.text.startsWith(expected, this.at)) {
      throw badRequest(`expected ${expected} at ${this.at}`)
    }
    this.at += expected.length
  }

  private list(operator: 'and' | 'or'): string {
    const parts: string[] = []
    this.take('(')
    do {
      parts.push(this.condition())
    } while (this.text[this.at] === ',' && ++this.at)
    this.take(')')
    return `(${parts.join(` ${operator} `)})`
  }

  private condition(): string {
    for (const operator of ['and', 'or'] as const) {
      if (this.text.startsWith(`${operator}(`, this.at)) {
        this.at += operator.length
        return this.list(operator)
      }
    }
    const name = /^[A-Za-z0-9_]+/.exec(this.text.slice(this.at))?.[0]
    if (!name) throw badRequest(`no column at ${this.at}`)
    this.at += name.length
    this.take('.')
    const operator = /^[a-z]+/.exec(this.text.slice(this.at))?.[0] ?? ''
    this.at += operator.length
    this.take('.')
    const column = `t.${ident(name)}`
    switch (operator) {
      case 'is':
        this.take('null')
        return `${column} is null`
      case 'eq':
        return `${column} = ${literal(this.value())}`
      case 'ilike':
        return `${column} ilike ${literal(this.value().replaceAll('*', '%'))}`
      case 'in': {
        const values: string[] = []
        this.take('(')
        do {
          values.push(literal(this.value()))
        } while (this.text[this.at] === ',' && ++this.at)
        this.take(')')
        return `${column} in (${values.join(', ')})`
      }
      default:
        throw badRequest(`unsupported operator ${operator}`)
    }
  }

  private value(): string {
    if (this.text[this.at] !== '"') {
      const plain = /^[^,()]*/.exec(this.text.slice(this.at))?.[0] ?? ''
      this.at += plain.length
      return plain
    }
    let value = ''
    for (this.at += 1; this.text[this.at] !== '"'; this.at += 1) {
      if (this.text[this.at] === '\\') this.at += 1
      if (this.at >= this.text.length) throw badRequest('unclosed quote')
      value += this.text[this.at]
    }
    this.at += 1
    return value
  }
}

const RESERVED = ['select', 'order', 'limit', 'offset']

function whereOf(params: URLSearchParams): string {
  const parts: string[] = []
  for (const [name, value] of params) {
    if (RESERVED.includes(name)) continue
    if (name !== 'and' && name !== 'or') {
      throw badRequest(`unsupported parameter ${name}`)
    }
    parts.push(LogicParser.read(name, value))
  }
  return parts.length > 0 ? ` where ${parts.join(' and ')}` : ''
}

function selectOf(select: string | null): string {
  const pairs = (select ?? '').split(',').map((item) => {
    const match = /^([A-Za-z0-9_]+)(::text)?$/.exec(item)
    if (!match) throw badRequest(`unsupported select ${item}`)
    return `${literal(match[1])}, t.${ident(match[1])}${match[2] ?? ''}`
  })
  return `json_build_object(${pairs.join(', ')}) as row`
}

function orderOf(order: string | null): string {
  if (!order) return ''
  const keys = order.split(',').map((item) => {
    const match =
      /^([A-Za-z0-9_]+)(?:\.(asc|desc))?(?:\.(nullsfirst|nullslast))?$/.exec(
        item
      )
    if (!match) throw badRequest(`unsupported order ${item}`)
    const nulls = match[3] ? ` nulls ${match[3].slice(5)}` : ''
    return `t.${ident(match[1])} ${match[2] ?? 'asc'}${nulls}`
  })
  return ` order by ${keys.join(', ')}`
}

type Row = { row: Record<string, unknown> }

async function assertTable(pg: PGlite, name: string): Promise<void> {
  const { rows } = await pg.query(
    `select 1 from pg_class where relnamespace = 'public'::regnamespace
       and relkind in ('r', 'v') and relname = $1`,
    [name]
  )
  if (rows.length > 0) return
  throw new Refusal(404, {
    code: 'PGRST205',
    message: `Could not find the table 'public.${name}' in the schema cache`,
  })
}

async function handleTable(
  pg: PGlite,
  request: Request,
  table: string,
  params: URLSearchParams
): Promise<Response> {
  await assertTable(pg, table)
  const name = `public.${ident(table)}`
  const prefer = request.headers.get('prefer') ?? ''
  const where = whereOf(params)

  if (request.method === 'GET') {
    const total = prefer.includes('count=exact')
      ? (
          await pg.query<{ total: number }>(
            `select count(*)::int as total from ${name} t${where}`
          )
        ).rows[0].total
      : null
    const offset = Number(params.get('offset') ?? 0)
    const limit = params.get('limit')
    if (total !== null && offset > 0 && offset >= total) {
      throw new Refusal(416, {
        code: 'PGRST103',
        message: 'Requested range not satisfiable',
      })
    }
    const { rows } = await pg.query<Row>(
      `select ${selectOf(params.get('select'))} from ${name} t${where}${orderOf(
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

  let change: string
  let values: unknown[] = []
  if (request.method === 'POST' || request.method === 'PATCH') {
    const body = (await request.json()) as Record<string, unknown>
    if (Array.isArray(body)) throw badRequest('one object was expected')
    const keys = Object.keys(body).map(ident)
    const record = `jsonb_populate_record(null::${name}, $1::jsonb) p`
    values = [JSON.stringify(body)]
    change =
      request.method === 'POST'
        ? `insert into ${name} (${keys.join(', ')}) select ${keys
            .map((key) => `p.${key}`)
            .join(', ')} from ${record} returning *`
        : `update ${name} t set ${keys
            .map((key) => `${key} = p.${key}`)
            .join(', ')} from ${record}${where} returning t.*`
  } else if (request.method === 'DELETE') {
    // Supabase loads pg-safeupdate, which refuses this too
    if (where === '') {
      throw new Refusal(400, {
        code: '21000',
        message: 'DELETE requires a WHERE clause',
      })
    }
    change = `delete from ${name} t${where} returning t.*`
  } else {
    return json({ message: 'Method not allowed' }, 405)
  }
  const wantsRows = prefer.includes('return=representation')
  const { rows } = await pg.query<Row>(
    `with t as (${change}) select ${
      wantsRows ? selectOf(params.get('select')) : '1 as row'
    } from t`,
    values
  )
  const status = request.method === 'POST' ? 201 : wantsRows ? 200 : 204
  return wantsRows
    ? json(
        rows.map(({ row }) => row),
        status
      )
    : new Response(null, { status })
}

interface FunctionInfo {
  names: string[] | null
  types: string[]
  returnsSet: boolean
}

/** A function is found by its name and the names of what it is given */
async function handleFunction(
  pg: PGlite,
  request: Request,
  name: string
): Promise<Response> {
  const given = (await request.json()) as Record<string, unknown>
  const { rows } = await pg.query<FunctionInfo>(
    `select proargnames as names, proretset as "returnsSet",
       array(select format_type(unnest(proargtypes::oid[]), null)) as types
     from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`,
    [name]
  )
  const found = rows.find(({ names, types }) =>
    Object.keys(given).every((key) =>
      (names ?? []).slice(0, types.length).includes(key)
    )
  )
  if (!found) {
    throw new Refusal(404, {
      code: 'PGRST202',
      message: `Could not find the function public.${name} in the schema cache`,
    })
  }
  const args = Object.keys(given).map(
    (key, index) =>
      `${ident(key)} => $${index + 1}::${
        found.types[(found.names ?? []).indexOf(key)]
      }`
  )
  const { rows: answers } = await pg.query<{ result: unknown }>(
    `select ${
      found.returnsSet ? 'to_json(t)' : 't'
    } as result from public.${ident(name)}(${args.join(', ')}) t`,
    Object.values(given)
  )
  return json(
    found.returnsSet ? answers.map(({ result }) => result) : answers[0]?.result
  )
}

interface ColumnInfo {
  table: string
  name: string
  format: string
  isRequired: boolean
  hasDefault: boolean
  maxLength: number | null
  isKey: boolean
  values: string[] | null
}

/** The description the Data API gives of itself, as far as tables go */
async function describe(pg: PGlite): Promise<Response> {
  const { rows } = await pg.query<ColumnInfo>(`
    select c.relname as table, a.attname as name,
      case when t.typtype = 'e' then 'public.' || t.typname
        else regexp_replace(format_type(a.atttypid, a.atttypmod), '\\(.*\\)', '') end as format,
      a.attnotnull as "isRequired",
      (a.atthasdef or a.attidentity <> '') as "hasDefault",
      case when t.typname = 'varchar' and a.atttypmod > 0 then a.atttypmod - 4 end as "maxLength",
      exists (select from pg_index i where i.indrelid = c.oid and i.indisprimary
        and a.attnum = any(i.indkey)) as "isKey",
      case when t.typtype = 'e' then
        array(select enumlabel::text from pg_enum where enumtypid = t.oid order by enumsortorder)
      end as values
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_type t on t.oid = a.atttypid
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
      and a.attnum > 0 and not a.attisdropped
      and has_table_privilege('service_role', c.oid, 'select')
    order by c.relname, a.attnum`)
  const definitions: Record<
    string,
    { required: string[]; properties: Record<string, object>; type: string }
  > = {}
  for (const column of rows) {
    const definition = (definitions[column.table] ??= {
      required: [],
      properties: {},
      type: 'object',
    })
    if (column.isRequired) definition.required.push(column.name)
    definition.properties[column.name] = {
      format: column.format,
      ...(column.hasDefault ? { default: 'made by the database' } : {}),
      ...(column.maxLength ? { maxLength: column.maxLength } : {}),
      ...(column.values ? { enum: column.values } : {}),
      ...(column.isKey
        ? { description: 'Note:\nThis is a Primary Key.<pk/>' }
        : {}),
      type: column.format.endsWith('[]') ? 'array' : 'string',
    }
  }
  return json({ swagger: '2.0', definitions })
}

// ---------- Auth ----------

interface AuthRow {
  id: string
  email: string | null
  phone: string | null
  email_confirmed_at: Date | null
  last_sign_in_at: Date | null
  raw_app_meta_data: Record<string, unknown>
  raw_user_meta_data: Record<string, unknown>
  is_anonymous: boolean
  banned_until: Date | null
  created_at: Date
}

/** Auth leaves out what is not set, except an email, which is an empty text */
function toUser(row: AuthRow): Record<string, unknown> {
  const times = {
    email_confirmed_at: row.email_confirmed_at,
    last_sign_in_at: row.last_sign_in_at,
    banned_until: row.banned_until,
    created_at: row.created_at,
  }
  return {
    id: row.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: row.email ?? '',
    phone: row.phone ?? '',
    app_metadata: row.raw_app_meta_data,
    user_metadata: row.raw_user_meta_data,
    identities: null,
    is_anonymous: row.is_anonymous,
    ...Object.fromEntries(
      Object.entries(times).filter(([, value]) => value !== null)
    ),
  }
}

const refuseUser = (status: number, errorCode: string, msg: string) =>
  new Refusal(status, { code: status, error_code: errorCode, msg })

const WEAKEST = 6

function checkPassword(password: unknown): void {
  if (typeof password !== 'string' || password.length >= WEAKEST) return
  throw refuseUser(422, 'weak_password', 'Password should be longer')
}

async function findUser(pg: PGlite, id: string): Promise<AuthRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw refuseUser(404, 'validation_failed', 'user_id must be an UUID')
  }
  const { rows } = await pg.query<AuthRow>(
    'select * from auth.users where id = $1',
    [id]
  )
  if (!rows[0]) throw refuseUser(404, 'user_not_found', 'User not found')
  return rows[0]
}

const DURATION = /^(\d+)h$/
const HOUR_MS = 3_600_000

/** Metadata is merged key by key, and null takes a key away */
function merged(
  stored: Record<string, unknown>,
  changes: unknown
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries({ ...stored, ...(changes as object) }).filter(
      ([, value]) => value !== null
    )
  )
}

async function saveUser(
  pg: PGlite,
  id: string,
  body: Record<string, unknown>
): Promise<Response> {
  checkPassword(body.password)
  const user = await findUser(pg, id)
  const bans = body.ban_duration as string | undefined
  const hours = bans && DURATION.exec(bans)?.[1]
  if (bans && bans !== 'none' && !hours) {
    throw refuseUser(
      400,
      'validation_failed',
      'invalid format for ban duration'
    )
  }
  await pg.query(
    `update auth.users set email = $2, raw_user_meta_data = $3, encrypted_password = $4,
       email_confirmed_at = $5, banned_until = $6, updated_at = now() where id = $1`,
    [
      id,
      body.email ?? user.email,
      JSON.stringify(merged(user.raw_user_meta_data, body.user_metadata)),
      body.password ? 'hashed' : null,
      body.email_confirm === true && !user.email_confirmed_at
        ? new Date()
        : user.email_confirmed_at,
      bans === undefined
        ? user.banned_until
        : hours
        ? new Date(Date.now() + Number(hours) * HOUR_MS)
        : null,
    ]
  )
  if (body.password) {
    await pg.query('delete from auth.sessions where user_id = $1', [id])
  }
  return json(toUser(await findUser(pg, id)))
}

async function handleUsers(
  pg: PGlite,
  request: Request,
  id: string | undefined,
  params: URLSearchParams
): Promise<Response> {
  if (id) {
    if (request.method === 'GET') return json(toUser(await findUser(pg, id)))
    if (request.method === 'PUT') {
      return saveUser(pg, id, (await request.json()) as Record<string, unknown>)
    }
    if (request.method === 'DELETE') {
      await findUser(pg, id)
      await pg.query('delete from auth.users where id = $1', [id])
      return json({})
    }
    return json({ msg: 'Method not allowed' }, 405)
  }
  if (request.method === 'POST') {
    const body = (await request.json()) as Record<string, unknown>
    if (!body.email) {
      throw refuseUser(400, 'validation_failed', 'Cannot create a user')
    }
    checkPassword(body.password)
    const made = randomUUID()
    await pg.query(
      `insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
       values ($1, $2, $3, '{"provider":"email","providers":["email"]}', $4)`,
      [
        made,
        body.email,
        body.email_confirm ? new Date() : null,
        JSON.stringify(body.user_metadata ?? {}),
      ]
    )
    return json(toUser(await findUser(pg, made)))
  }
  if (request.method !== 'GET') return json({ msg: 'Method not allowed' }, 405)
  const filter = params.get('filter')
  const where = filter
    ? `where email like ${literal(
        `%${filter}%`
      )} or raw_user_meta_data->>'full_name' ilike ${literal(`%${filter}%`)}`
    : ''
  const perPage = Number(params.get('per_page') ?? 50)
  const offset = (Number(params.get('page') ?? 1) - 1) * perPage
  const { rows: counted } = await pg.query<{ total: number }>(
    `select count(*)::int as total from auth.users ${where}`
  )
  const { rows } = await pg.query<AuthRow>(
    `select * from auth.users ${where} order by created_at desc limit ${perPage} offset ${offset}`
  )
  return json({ users: rows.map(toUser), aud: 'authenticated' }, 200, {
    'X-Total-Count': String(counted[0].total),
  })
}

// ---------- The server ----------

const STATUS_BY_CODE: Record<string, number> = {
  '23503': 409,
  '23505': 409,
  '42501': 403,
  '42883': 404,
  '42P01': 404,
}

async function handle(pg: PGlite, request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (
    request.headers.get('apikey') !== APP_EMULATOR_KEY ||
    // The gateway takes new keys as keys only, never as a token
    request.headers.get('authorization') !== null
  ) {
    return json({ message: 'Invalid API key' }, 401)
  }
  const users = /^\/auth\/v1\/admin\/users(?:\/([^/]+))?$/.exec(url.pathname)
  const isAuth = users !== null
  // Auth has its own role, which may do anything in its own schema
  if (!isAuth) await pg.exec('set role service_role')
  try {
    if (users) return await handleUsers(pg, request, users[1], url.searchParams)
    if (url.pathname === '/rest/v1/') {
      await pg.exec('reset role')
      return await describe(pg)
    }
    const path = /^\/rest\/v1\/(rpc\/)?([^/]+)$/.exec(url.pathname)
    if (!path) return json({ message: 'Not found' }, 404)
    return path[1]
      ? await handleFunction(pg, request, path[2])
      : await handleTable(pg, request, path[2], url.searchParams)
  } catch (error) {
    if (error instanceof Refusal) return json(error.body, error.status)
    const { code, message } = error as { code?: string; message: string }
    if (isAuth && code === '23505') {
      return json(
        { code: 422, error_code: 'email_exists', msg: 'Already registered' },
        422
      )
    }
    const status = (code && STATUS_BY_CODE[code]) || 400
    return json({ code: code ?? null, message }, status)
  } finally {
    await pg.exec('reset role')
  }
}

export async function startAppEmulator({
  dataDir,
  port = 0,
  functions = true,
}: AppEmulatorOptions = {}): Promise<AppEmulator> {
  const pg = new PGlite(dataDir)
  await pg.exec(ROLES)
  await pg.exec(AUTH_SCHEMA_SQL)
  const { rows } = await pg.query<{ ready: boolean }>(
    "select to_regclass('public.billing_accounts') is not null as ready"
  )
  if (!rows[0].ready) {
    await pg.exec(APP_SCHEMA_SQL)
    if (functions) await pg.exec(APP_FUNCTIONS_SQL)
    await pg.exec(sampleDataSql())
  }

  const requests: AppEmulator['requests'] = []
  let queue: Promise<unknown> = Promise.resolve()
  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    fetch(request) {
      const { pathname, search } = new URL(request.url)
      requests.push({
        method: request.method,
        url: pathname + search,
        authorization: request.headers.get('authorization'),
      })
      const run = queue.then(() => handle(pg, request))
      queue = run.catch(() => undefined)
      return run
    },
  })

  return {
    url: `http://127.0.0.1:${server.port}`,
    key: APP_EMULATOR_KEY,
    admin: pg,
    requests,
    async reset() {
      requests.length = 0
      await pg.exec(`
        truncate auth.users, public.support_tickets, public.entitlement_configs,
          public.admin_audit_log restart identity cascade;
      `)
      await pg.exec(sampleDataSql())
    },
    async stop() {
      await server.stop(true)
      await pg.close()
    },
  }
}
