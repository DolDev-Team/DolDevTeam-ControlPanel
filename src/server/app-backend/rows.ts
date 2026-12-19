import 'server-only'
import { randomUUID } from 'node:crypto'
import { keyColumns, readFilter, userColumn } from '~/lib/app-tables'
import type { AppColumn, AppRow, AppTable } from '~/lib/app-tables'
import { isPlainObject, stableJson } from '~/lib/objects'
import { ApiError } from '../http'
import { AppBackendError, appFetch, isAppBackendError } from './client'
import type { AppBackend } from './client'

/**
 * Rows of the tables an app's project declared. Every request names its columns, and
 * every edit and delete filters on the whole key of one row it has just read: without a
 * filter, the Data API would change the table.
 */

export const ROWS_PER_PAGE = 25

const pathOf = (table: AppTable) => `/rest/v1/${table.name}`

/** Numbers as text, so one past 2^53 is not rounded on the way */
function selectOf(columns: AppColumn[]): string {
  return columns
    .map(({ name, kind }) =>
      kind === 'integer' || kind === 'number' ? `${name}::text` : name
    )
    .join(',')
}

/** A value inside and=(…), where commas and brackets of its own mean nothing */
function quote(value: string): string {
  return `"${value.replace(/["\\]/g, '\\$&')}"`
}

const equals = (name: string, value: unknown) =>
  value === null ? `${name}.is.null` : `${name}.eq.${quote(String(value))}`

/** Text anywhere in a column. `*` is the API's own wildcard: any one character then */
function contains(name: string, term: string): string {
  const pattern = term.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_')
  return `${name}.ilike.${quote(`*${pattern}*`)}`
}

const and = (conditions: string[]): Record<string, string> =>
  conditions.length > 0 ? { and: `(${conditions.join(',')})` } : {}

/** Never empty: a request for "no condition" is one for the whole table */
function keyFilter(table: AppTable, key: AppRow): string[] {
  const keys = keyColumns(table)
  if (keys.length === 0 || keys.some(({ name }) => key[name] === undefined)) {
    throw new AppBackendError('not_found')
  }
  return keys.map(({ name }) => equals(name, key[name]))
}

/** Page after page must not skip or repeat a row, so the key settles what is equal */
function orderOf(table: AppTable): string {
  const direction = table.isDescending ? 'desc' : 'asc'
  const keys = keyColumns(table).map(({ name }) => name)
  const first = table.orderBy || keys[0]
  return [
    ...(first ? [`${first}.${direction}.nullslast`] : []),
    ...keys
      .filter((name) => name !== first)
      .map((name) => `${name}.${direction}`),
  ].join(',')
}

/** Which integer columns a search looks in, from the widest to none at all */
const INTEGER_SEARCHES = ['all', 'keys', 'none'] as const

type IntegerSearch = (typeof INTEGER_SEARCHES)[number]

/** What a search box means for one table; null when no column could hold it */
function searchCondition(
  table: AppTable,
  term: string,
  userIds: string[],
  integers: IntegerSearch
): string | null {
  const owner = userColumn(table)
  const parts = table.columns.flatMap((column) => {
    if (column.kind === 'text') return [contains(column.name, term)]
    const isExact =
      column.kind === 'uuid' ||
      (column.kind === 'integer' &&
        (integers === 'all' || (integers === 'keys' && column.isKey)))
    const value = isExact ? readFilter(column, term) : null
    return value === null ? [] : [equals(column.name, value)]
  })
  if (owner && userIds.length > 0) {
    parts.push(`${owner.name}.in.(${userIds.map(quote).join(',')})`)
  }
  return parts.length > 0 ? `or(${parts.join(',')})` : null
}

function readRows(data: unknown): AppRow[] {
  if (!Array.isArray(data) || !data.every(isPlainObject)) {
    throw new AppBackendError('invalid_response')
  }
  return data
}

/** The number after the slash of Content-Range */
function readTotal(headers: Headers): number {
  const total = Number(headers.get('content-range')?.split('/')[1])
  if (!Number.isSafeInteger(total))
    throw new AppBackendError('invalid_response')
  return total
}

export interface RowsQuery {
  page: number
  /** What someone typed in the search box */
  search: string
  /** Accounts the search box turned out to name, for the user column */
  userIds: string[]
  /** Exact values, by column */
  filters: Record<string, string>
}

export interface RowsPage {
  rows: AppRow[]
  total: number
}

/** One page of a table. Past the end it is empty, with the total still right */
export async function listAppRows(
  backend: AppBackend,
  table: AppTable,
  { page, search, userIds, filters }: RowsQuery
): Promise<RowsPage> {
  const exact = table.columns.flatMap((column) => {
    const wanted = filters[column.name]
    if (wanted === undefined) return []
    return [{ column, value: readFilter(column, wanted) }]
  })
  // A value the column could never hold matches nothing, and is not worth asking
  if (exact.some(({ value }) => value === null)) return { rows: [], total: 0 }
  const base = exact.map(({ column, value }) => equals(column.name, value))

  const read = async (integers: IntegerSearch): Promise<RowsPage> => {
    const found =
      search === '' ? '' : searchCondition(table, search, userIds, integers)
    if (found === null) return { rows: [], total: 0 }
    const query = and([...base, ...(found ? [found] : [])])
    const order = orderOf(table)
    const ask = (limit: number, offset: number) =>
      appFetch(backend, pathOf(table), {
        query: {
          select: selectOf(table.columns),
          ...query,
          ...(order ? { order } : {}),
          limit: String(limit),
          offset: String(offset),
        },
        headers: { Prefer: 'count=exact' },
      })
    try {
      const answer = await ask(ROWS_PER_PAGE, (page - 1) * ROWS_PER_PAGE)
      return { rows: readRows(answer.data), total: readTotal(answer.headers) }
    } catch (error) {
      // An offset past the last row is refused rather than answered with nothing
      if (
        page === 1 ||
        !isAppBackendError(error) ||
        error.code !== 'past_end'
      ) {
        throw error
      }
      return { rows: [], total: readTotal((await ask(1, 0)).headers) }
    }
  }

  const searches = search === '' ? (['none'] as const) : INTEGER_SEARCHES
  for (const integers of searches) {
    try {
      return await read(integers)
    } catch (error) {
      // Digits too many for one integer column can still be in a wider one, which a key
      // often is, or in a text
      if (!isAppBackendError(error) || error.code !== 'out_of_range') {
        throw error
      }
    }
  }
  // What is left is a filter too long for its column, which no row matches
  return { rows: [], total: 0 }
}

/** The rows of one user, for their own page */
export async function listUserRows(
  backend: AppBackend,
  table: AppTable,
  userId: string
): Promise<RowsPage> {
  const owner = userColumn(table)
  if (!owner) return { rows: [], total: 0 }
  return listAppRows(backend, table, {
    page: 1,
    search: '',
    userIds: [],
    filters: { [owner.name]: userId },
  })
}

/** The row of each of these users, where a table has one per user */
export async function readRowsOfUsers(
  backend: AppBackend,
  table: AppTable,
  userIds: string[]
): Promise<Map<string, AppRow>> {
  const owner = userColumn(table)
  if (!owner || userIds.length === 0) return new Map()
  const { data } = await appFetch(backend, pathOf(table), {
    query: {
      select: selectOf(table.columns),
      ...and([`${owner.name}.in.(${userIds.map(quote).join(',')})`]),
    },
  })
  return new Map(readRows(data).map((row) => [String(row[owner.name]), row]))
}

/**
 * The one row a key names. Two would mean the declared key is not the real one, and the
 * edit that follows would reach both.
 */
export async function readAppRow(
  backend: AppBackend,
  table: AppTable,
  key: AppRow
): Promise<AppRow> {
  const { data } = await appFetch(backend, pathOf(table), {
    query: {
      select: selectOf(table.columns),
      ...and(keyFilter(table, key)),
      limit: '2',
    },
  })
  const [row, another] = readRows(data)
  if (!row) throw new AppBackendError('not_found')
  if (another) {
    throw new ApiError(
      409,
      'ambiguous_key',
      'Khoá đã khai báo không phân biệt được các dòng. Hãy đánh dấu đủ các cột khoá của bảng'
    )
  }
  return row
}

const RETURNING = { Prefer: 'return=representation' }

/** Adds a row. A column nobody filled in is left to the app's database */
export async function insertAppRow(
  backend: AppBackend,
  table: AppTable,
  values: AppRow
): Promise<AppRow> {
  const made = table.columns.flatMap(
    ({ name, kind, fill }): [string, string][] =>
      fill === 'panel' && values[name] === undefined
        ? [[name, kind === 'uuid' ? randomUUID() : new Date().toISOString()]]
        : []
  )
  const { data } = await appFetch(backend, pathOf(table), {
    method: 'POST',
    query: { select: selectOf(table.columns) },
    headers: RETURNING,
    body: { ...values, ...Object.fromEntries(made) },
  })
  const [row] = readRows(data)
  if (!row) throw new AppBackendError('invalid_response')
  return row
}

/** Text longer than this is compared here instead of in the address of the request */
const MAX_IN_ADDRESS = 200

/** What the row said when it was opened is still what it says */
function stillEquals(table: AppTable, before: AppRow): string[] {
  return table.columns
    .filter(
      ({ name, kind }) =>
        before[name] !== undefined &&
        kind !== 'json' &&
        String(before[name]).length <= MAX_IN_ADDRESS
    )
    .map(({ name }) => equals(name, before[name]))
}

function changedError(): ApiError {
  return new ApiError(
    409,
    'row_changed',
    'Dòng này vừa đổi ở nơi khác. Hãy tải lại trang rồi sửa lại'
  )
}

export interface RowChange {
  key: AppRow
  /** The old values of exactly the columns in `changes`, as they were shown */
  before: AppRow
  changes: AppRow
}

/**
 * Changes one row, only if it still says what the person saw. The app may be writing to
 * it at the same moment, so the same condition is part of the request as well.
 */
export async function updateAppRow(
  backend: AppBackend,
  table: AppTable,
  { key, before, changes }: RowChange
): Promise<{ before: AppRow; after: AppRow }> {
  const current = await readAppRow(backend, table, key)
  const names = Object.keys(changes)
  const isSame = names.every(
    (name) =>
      stableJson(current[name] ?? null) === stableJson(before[name] ?? null)
  )
  if (!isSame) throw changedError()
  const old = Object.fromEntries(names.map((name) => [name, current[name]]))
  const { data } = await appFetch(backend, pathOf(table), {
    method: 'PATCH',
    query: {
      select: selectOf(table.columns),
      ...and([...keyFilter(table, key), ...stillEquals(table, old)]),
    },
    headers: RETURNING,
    body: changes,
  })
  const [after] = readRows(data)
  if (!after) throw changedError()
  return { before: current, after }
}

export async function deleteAppRow(
  backend: AppBackend,
  table: AppTable,
  key: AppRow
): Promise<AppRow> {
  const row = await readAppRow(backend, table, key)
  await appFetch(backend, pathOf(table), {
    method: 'DELETE',
    query: and(keyFilter(table, key)),
  })
  return row
}
