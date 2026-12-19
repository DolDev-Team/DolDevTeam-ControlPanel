import 'server-only'
import { isRawTimestamp, parseTimestamp } from '~/lib/timestamps'
import { DbError, isDbError } from './errors'
import { TABLES, defaultColumns } from './tables'
import type { ColumnDef } from './tables'
import type {
  Database,
  FunctionName,
  Row,
  SelectOptions,
  TableName,
  Where,
  WriteOptions,
} from './types'

const CHUNK_SIZE = 500
const INT4_MIN = -2147483648
const INT4_MAX = 2147483647

/** A refused call. Column names come from code, so they are safe to mention */
function refuse(message: string): DbError {
  return new DbError('unknown', { message })
}

/** Keeps a hostile key out of the error message */
function printable(name: string): string {
  return /^[a-z_][a-z0-9_]*$/.test(name) ? name : '<invalid>'
}

/** Refuses a table that tables.ts does not have */
function assertTable(table: TableName): void {
  if (!Object.hasOwn(TABLES, table)) throw refuse('Unknown table')
}

/** Looks up a column, refusing a table or column that tables.ts does not have */
function columnOf(table: TableName, name: string): ColumnDef {
  assertTable(table)
  const { columns } = TABLES[table]
  if (!Object.hasOwn(columns, name)) {
    throw refuse(`Unknown column ${printable(name)} on ${table}`)
  }
  return columns[name]
}

/** Refuses text Postgres cannot store: PostgREST would answer with an error of its own */
function assertStorableText(value: string, column: string): void {
  if (value.includes('\u0000') || !value.isWellFormed()) {
    throw refuse(`Text in ${printable(column)} cannot be stored`)
  }
}

/** Refuses what Postgres cannot store in JSON */
function assertJsonSafe(value: unknown, column: string): void {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw refuse(`Non-finite number in ${printable(column)}`)
  }
  if (typeof value === 'string') assertStorableText(value, column)
  if (Array.isArray(value)) {
    value.forEach((item) => assertJsonSafe(item, column))
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assertJsonSafe(key, column)
      assertJsonSafe(item, column)
    }
  }
}

/** A JSON value as the database will return it: plain data, no undefined */
function cleanJson(value: unknown, column: string): unknown {
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw refuse(`Value of ${printable(column)} is not JSON`)
  }
  if (serialized === undefined) {
    throw refuse(`Value of ${printable(column)} is not JSON`)
  }
  assertJsonSafe(value, column)
  return JSON.parse(serialized)
}

/** A Date as text; an invalid one reads as text no parser accepts */
function timestampText(value: unknown): string | null {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    const time = (value as Date).getTime()
    return Number.isNaN(time) ? 'Invalid Date' : (value as Date).toISOString()
  }
  return typeof value === 'string' ? value : null
}

/** Any accepted timestamp as a millisecond UTC ISO string */
function cleanTimestamp(value: unknown, column: string): string {
  const text = timestampText(value)
  const clean = text === null ? null : parseTimestamp(text)
  if (clean === null) throw refuse(`Invalid timestamp in ${printable(column)}`)
  return clean
}

/**
 * A timestamp read back. One that is not an instant stays as the text the database
 * sent: rows are validated one by one, so it costs its own row, shown as invalid
 * with what it holds, and not the whole table with an error nobody can act on.
 */
function readTimestamp(value: unknown): string {
  const text = timestampText(value) ?? String(value)
  return parseTimestamp(text) ?? text
}

/** A text value the database can store */
function cleanText(value: unknown, column: string): string {
  if (typeof value !== 'string') {
    throw refuse(`Value of ${printable(column)} must be text`)
  }
  assertStorableText(value, column)
  return value
}

/** An integer the `integer` column type can hold */
function cleanInt(value: unknown, column: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw refuse(`Non-finite number in ${printable(column)}`)
  }
  if (!Number.isInteger(value) || value < INT4_MIN || value > INT4_MAX) {
    throw refuse(`Value of ${printable(column)} must be a 32-bit integer`)
  }
  return value
}

/** Checks one non-null value against its declared type and converts it */
function cleanScalar(definition: ColumnDef, value: unknown, column: string) {
  switch (definition.type) {
    case 'text':
      return cleanText(value, column)
    case 'int':
      return cleanInt(value, column)
    case 'bool':
      if (typeof value !== 'boolean') {
        throw refuse(`Value of ${printable(column)} must be a boolean`)
      }
      return value
    case 'timestamp':
      return cleanTimestamp(value, column)
    case 'json':
      return cleanJson(value, column)
  }
}

/** Drops undefined keys and refuses unknown columns and bad values */
function cleanRow(table: TableName, row: Row): Row {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    throw refuse('A row must be an object')
  }
  const clean: Row = {}
  for (const [name, value] of Object.entries(row)) {
    if (value === undefined) continue
    const definition = columnOf(table, name)
    clean[name] = value === null ? null : cleanScalar(definition, value, name)
  }
  return clean
}

/** Bulk rows share one shape: the union of keys, absent values filled null */
function alignRows(table: TableName, rows: Row[]): Row[] {
  const clean = rows.map((row) => cleanRow(table, row))
  const names = Array.from(new Set(clean.flatMap((row) => Object.keys(row))))
  if (names.length === 0) throw refuse('A row must have at least one column')
  return clean.map((row) =>
    Object.fromEntries(names.map((name) => [name, row[name] ?? null]))
  )
}

/** Refuses filters the database would read differently from what was meant */
function cleanWhere(table: TableName, where: Where | undefined): Where {
  assertTable(table)
  const clean: Where = {}
  for (const [name, value] of Object.entries(where ?? {})) {
    const definition = columnOf(table, name)
    if (value === undefined) {
      throw refuse(`Undefined filter on ${printable(name)}`)
    }
    if (definition.heavy) throw refuse(`Cannot filter on ${printable(name)}`)
    if (value === null) {
      clean[name] = null
    } else if (definition.type === 'json') {
      throw refuse(`A JSON column only filters on null: ${printable(name)}`)
    } else if (
      definition.type === 'timestamp' &&
      typeof value === 'string' &&
      isRawTimestamp(value)
    ) {
      // A save replacing a stamp a hand edit left, compared in the database's terms
      clean[name] = value
    } else {
      clean[name] = cleanScalar(definition, value, name) as string
    }
  }
  return clean
}

/** A where clause for update or delete, which must never match by accident */
function cleanRequiredWhere(table: TableName, where: Where): Where {
  const clean = cleanWhere(table, where)
  if (Object.keys(clean).length === 0) {
    throw refuse(`A where clause is required on ${table}`)
  }
  return clean
}

/** The listed columns after validation, or the non-heavy default */
function resolveColumns(table: TableName, names: string[] | undefined) {
  assertTable(table)
  if (names === undefined) return defaultColumns(table)
  if (!Array.isArray(names) || names.length === 0) {
    throw refuse('A column list must not be empty')
  }
  names.forEach((name) => columnOf(table, name))
  return Array.from(new Set(names))
}

/** The sort keys, always ending in the primary key so order is deterministic */
function resolveOrder(
  table: TableName,
  orderBy: SelectOptions['orderBy']
): { column: string; ascending: boolean }[] {
  const seen = new Set<string>()
  const order: { column: string; ascending: boolean }[] = []
  for (const { column, ascending } of orderBy ?? []) {
    const definition = columnOf(table, column)
    if (definition.type === 'json' || definition.heavy) {
      throw refuse(`Cannot sort on ${printable(column)}`)
    }
    if (seen.has(column)) continue
    seen.add(column)
    order.push({ column, ascending: ascending ?? true })
  }
  const { primaryKey } = TABLES[table]
  if (!seen.has(primaryKey)) order.push({ column: primaryKey, ascending: true })
  return order
}

/** A limit or offset must be a non-negative integer when given */
function assertCount(value: number | undefined, name: string): void {
  if (value === undefined) return
  if (!Number.isInteger(value) || value < 0) {
    throw refuse(`${name} must be a non-negative integer`)
  }
}

/** One returned value in the shape callers get */
function readValue(definition: ColumnDef, value: unknown) {
  if (value === undefined || value === null) return null
  if (definition.type === 'timestamp') return readTimestamp(value)
  if (definition.type === 'int') return Number(value)
  return value
}

/** Exactly the requested columns: timestamps normalised, null never undefined */
function readRow(table: TableName, row: Row, columns: string[]): Row {
  return Object.fromEntries(
    columns.map((name) => [
      name,
      readValue(TABLES[table].columns[name], row[name]),
    ])
  )
}

/** Splits rows into insert batches */
function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size))
  }
  return chunks
}

/** Sorts mutation results by primary key when it was returned */
function byPrimaryKey(table: TableName, rows: Row[]): Row[] {
  const { primaryKey } = TABLES[table]
  if (rows.length < 2 || !(primaryKey in rows[0])) return rows
  return [...rows].sort((a, b) => {
    const left = a[primaryKey] as string | number
    const right = b[primaryKey] as string | number
    return left < right ? -1 : left > right ? 1 : 0
  })
}

/** Runs an adapter call, letting only a DbError out of this layer */
async function guarded<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    throw isDbError(error) ? error : new DbError('unknown')
  }
}

/**
 * The one wrapper in front of PostgREST. It refuses unknown names and values a column
 * cannot hold before anything is sent, and gives callers one row shape: timestamps as
 * millisecond UTC ISO strings, null never undefined. Chunked inserts are not atomic as
 * a whole; what must be all or nothing is a Postgres function, through `call`.
 */
export function normalizeDatabase(inner: Database): Database {
  const select = (table: TableName, options: SelectOptions = {}) =>
    guarded(async () => {
      const columns = resolveColumns(table, options.columns)
      const where = cleanWhere(table, options.where)
      const orderBy = resolveOrder(table, options.orderBy)
      assertCount(options.limit, 'limit')
      assertCount(options.offset, 'offset')
      if (options.limit === 0) return []
      const rows = await inner.select(table, {
        columns,
        where,
        orderBy,
        limit: options.limit,
        offset: options.offset,
      })
      return rows.map((row) => readRow(table, row, columns))
    })

  return {
    select,

    insert: (table: TableName, rows: Row[], options: WriteOptions = {}) =>
      guarded(async () => {
        const returning = resolveColumns(table, options.returning)
        if (!Array.isArray(rows)) throw refuse('insert needs an array of rows')
        if (rows.length === 0) return []
        const inserted: Row[] = []
        for (const batch of chunk(alignRows(table, rows), CHUNK_SIZE)) {
          const result = await inner.insert(table, batch, { returning })
          inserted.push(...result.map((row) => readRow(table, row, returning)))
        }
        return inserted
      }),

    update: (
      table: TableName,
      where: Where,
      patch: Row,
      options: WriteOptions = {}
    ) =>
      guarded(async () => {
        const returning = resolveColumns(table, options.returning)
        const filter = cleanRequiredWhere(table, where)
        const changes = cleanRow(table, patch)
        if (Object.keys(changes).length === 0) {
          return select(table, { where: filter, columns: returning })
        }
        const rows = await inner.update(table, filter, changes, { returning })
        return byPrimaryKey(
          table,
          rows.map((row) => readRow(table, row, returning))
        )
      }),

    delete: (table: TableName, where: Where) =>
      guarded(async () => {
        const filter = cleanRequiredWhere(table, where)
        return inner.delete(table, filter)
      }),

    count: (table: TableName, where?: Where) =>
      guarded(async () => {
        const total = await inner.count(table, cleanWhere(table, where))
        // A failed or non-numeric count must never read as an empty table
        if (!Number.isInteger(total) || total < 0) throw new DbError('unknown')
        return total
      }),

    call: (name: FunctionName, payload: unknown) =>
      guarded(async () => inner.call(name, cleanJson(payload, 'payload'))),

    ping: () => guarded(() => inner.ping()),
  }
}
