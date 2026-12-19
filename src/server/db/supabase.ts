import 'server-only'
import { getSupabaseConnection } from '../env'
import { DbError, fromPostgrestResponse } from './errors'
import { TABLES, defaultColumns, physicalName } from './tables'
import type {
  Database,
  Row,
  SelectOptions,
  ServerEnv,
  TableName,
  Where,
} from './types'

const PAGE_SIZE = 500
const REQUEST_TIMEOUT_MS = 10_000

export interface SupabaseOptions {
  /** Replaces the network, for tests */
  fetch?: typeof fetch
  timeoutMs?: number
}

interface PostgrestResult {
  status: number
  contentRange: string | null
  text: string
}

type PatchedFetch = typeof fetch & { _nextOriginalFetch?: typeof fetch }

/**
 * The fetch that never touches Next's cache tracking. Next 16 keeps it on the
 * patched function itself, not on globalThis (patch-fetch.js:997). A plain
 * no-store fetch would flip a static page to dynamic outside unstable_cache
 * (patch-fetch.js:562-601), so reads must not go through it. With the signal
 * set below, this is the native fetch, without React's request dedupe.
 */
export function resolveBaseFetch(): typeof fetch {
  const current = globalThis.fetch as PatchedFetch
  return current._nextOriginalFetch ?? current
}

/** Adds filters. URLSearchParams encodes them; eq values are never quoted */
function appendWhere(params: URLSearchParams, where: Where | undefined): void {
  for (const [column, value] of Object.entries(where ?? {})) {
    params.append(column, value === null ? 'is.null' : `eq.${value}`)
  }
}

/** The PostgREST order parameter, with nulls placed explicitly */
function orderParam(orderBy: NonNullable<SelectOptions['orderBy']>): string {
  return orderBy
    .map(({ column, ascending = true }) =>
      ascending ? `${column}.asc.nullslast` : `${column}.desc.nullsfirst`
    )
    .join(',')
}

/** The total after the slash in Content-Range, so `*\/0` reads as zero */
function parseTotal(contentRange: string | null): number | null {
  const match = contentRange?.match(/\/(\d+)\s*$/)
  return match ? Number(match[1]) : null
}

/** Parses a success body; one that is not a JSON array is a broken gateway */
function parseRows(text: string): Row[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new DbError('connection')
  }
  if (!Array.isArray(parsed)) throw new DbError('connection')
  return parsed as Row[]
}

/**
 * Talks to PostgREST over raw fetch. It sends no User-Agent of its own (Node's
 * default is fine), since secret keys are refused for browser agents.
 */
export function createSupabaseDatabase(
  env: ServerEnv,
  options: SupabaseOptions = {}
): Database {
  let connection: ReturnType<typeof getSupabaseConnection>
  try {
    connection = getSupabaseConnection(env)
  } catch {
    throw new DbError('auth', { advice: 'database_not_configured' })
  }
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS

  /** One request. Network failures, aborts and blocked redirects all land here */
  async function request(
    path: string,
    init: { method: string; prefer?: string; range?: string; body?: string }
  ): Promise<PostgrestResult> {
    const headers: Record<string, string> = {
      apikey: connection.key,
      Accept: 'application/json',
    }
    if (connection.isJwt) headers.Authorization = `Bearer ${connection.key}`
    if (init.prefer) headers.Prefer = init.prefer
    if (init.range) headers.Range = init.range
    if (init.body !== undefined) headers['Content-Type'] = 'application/json'
    const run = options.fetch ?? resolveBaseFetch()
    try {
      const response = await run(`${connection.url}/rest/v1/${path}`, {
        method: init.method,
        headers,
        body: init.body,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      })
      return {
        status: response.status,
        contentRange: response.headers.get('content-range'),
        text: await response.text(),
      }
    } catch {
      throw new DbError('connection')
    }
  }

  /** Throws the mapped error unless the status is a success */
  function assertOk(result: PostgrestResult): PostgrestResult {
    if (result.status >= 200 && result.status < 300) return result
    throw fromPostgrestResponse(result.status, result.text)
  }

  /** A mutation returning rows, with only the columns asked for */
  async function mutate(
    method: string,
    table: TableName,
    params: URLSearchParams,
    returning: string[],
    body?: unknown
  ): Promise<Row[]> {
    params.set('select', returning.join(','))
    const result = await request(`${physicalName(table)}?${params}`, {
      method,
      prefer: 'return=representation',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return parseRows(assertOk(result).text)
  }

  return {
    /**
     * Pages until every row is read. db-max-rows silently caps a response at
     * any size the project chose, so a short page proves nothing: the first
     * page asks for the total, and only that total or an empty page ends the
     * loop. An offset past the end answers 416 with count=exact, which is an
     * empty result rather than a failure.
     */
    async select(table, selectOptions = {}) {
      const columns = selectOptions.columns ?? defaultColumns(table)
      const start = selectOptions.offset ?? 0
      const limit = selectOptions.limit ?? Number.POSITIVE_INFINITY
      const rows: Row[] = []
      let total: number | null = null
      while (rows.length < limit) {
        const params = new URLSearchParams({ select: columns.join(',') })
        appendWhere(params, selectOptions.where)
        params.set(
          'order',
          orderParam(
            selectOptions.orderBy ?? [
              { column: TABLES[table].primaryKey, ascending: true },
            ]
          )
        )
        params.set('limit', String(Math.min(PAGE_SIZE, limit - rows.length)))
        params.set('offset', String(start + rows.length))
        const result = await request(`${physicalName(table)}?${params}`, {
          method: 'GET',
          prefer: total === null ? 'count=exact' : undefined,
        })
        if (result.status === 416) break
        const page = parseRows(assertOk(result).text)
        rows.push(...page)
        total ??= parseTotal(result.contentRange)
        if (page.length === 0) break
        if (total !== null && start + rows.length >= total) break
      }
      return rows
    },

    async insert(table, rows, writeOptions = {}) {
      return mutate(
        'POST',
        table,
        new URLSearchParams(),
        writeOptions.returning ?? defaultColumns(table),
        rows
      )
    },

    async update(table, where, patch, writeOptions = {}) {
      const params = new URLSearchParams()
      appendWhere(params, where)
      return mutate(
        'PATCH',
        table,
        params,
        writeOptions.returning ?? defaultColumns(table),
        patch
      )
    },

    async delete(table, where) {
      const params = new URLSearchParams()
      appendWhere(params, where)
      const rows = await mutate('DELETE', table, params, [
        TABLES[table].primaryKey,
      ])
      return rows.length
    },

    async count(table, where) {
      const params = new URLSearchParams({ select: TABLES[table].primaryKey })
      appendWhere(params, where)
      const result = assertOk(
        await request(`${physicalName(table)}?${params}`, {
          method: 'GET',
          prefer: 'count=exact',
          range: '0-0',
        })
      )
      parseRows(result.text)
      const total = parseTotal(result.contentRange)
      if (total === null) throw new DbError('unknown')
      return total
    },

    /** The function answers with JSON; anything else is a broken gateway */
    async call(name, payload) {
      const { text } = assertOk(
        await request(`rpc/${physicalName(name)}`, {
          method: 'POST',
          body: JSON.stringify({ payload }),
        })
      )
      try {
        return JSON.parse(text) as unknown
      } catch {
        throw new DbError('connection')
      }
    },

    async ping() {
      const params = new URLSearchParams({ select: 'version', limit: '1' })
      const result = await request(
        `${physicalName('schema_migrations')}?${params}`,
        {
          method: 'GET',
        }
      )
      parseRows(assertOk(result).text)
    },
  }
}
